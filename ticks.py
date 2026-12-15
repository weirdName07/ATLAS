"""Bridge Yahoo PricingData messages to local SSE subscriptions."""
import asyncio
import base64
import binascii
import json
import math
import time
from google.protobuf import descriptor_pb2, descriptor_pool, message_factory
from google.protobuf.message import DecodeError
from websockets.asyncio.client import connect
from websockets.exceptions import WebSocketException

# PricingData subset. Unknown wire fields are skipped by protobuf.
schema = descriptor_pb2.FileDescriptorProto(name="atlas_ticks.proto",syntax="proto3")
message = schema.message_type.add(name="PricingData")
field = descriptor_pb2.FieldDescriptorProto
for name,num,kind in [("symbol",1,field.TYPE_STRING),("price",2,field.TYPE_FLOAT),
                      ("millis",3,field.TYPE_SINT64),("change",8,field.TYPE_FLOAT)]:
    message.field.add(name=name,number=num,type=kind,label=field.LABEL_OPTIONAL)
PricingData = message_factory.GetMessageClass(descriptor_pool.DescriptorPool().Add(schema).message_types_by_name["PricingData"])
LATEST = {}


def decode(raw):
    obj = json.loads(raw)
    if obj.get("type")!="pricing":
        return None
    p = PricingData.FromString(base64.b64decode(obj["message"],validate=True))
    if not p.millis or not math.isfinite(p.price) or not math.isfinite(p.change):
        return None
    return dict(symbol=p.symbol,price=round(p.price,7 if abs(p.price)<10 else 5),
                timestamp=p.millis//1000,change=round(p.change,2))


def merge(row,period="1d"):
    tick = LATEST.get(row.get("symbol"))
    if not tick or tick["timestamp"]<=row.get("timestamp",0) or not row.get("points"):
        return row
    points = row["points"]
    change = tick["change"] if period=="1d" else row["change"]
    if period!="1d" and points[0][1]:
        change = round((tick["price"]/points[0][1]-1)*100,2)
    return {**row,**tick,"change":change,"points":points+[[tick["timestamp"],tick["price"]]]}


async def events(symbols):
    def event(data):
        return "data: "+json.dumps(data)+"\n\n"
    while True:
        try:
            async with connect("wss://streamer.finance.yahoo.com/?version=2",open_timeout=8,close_timeout=2) as ws:
                await ws.send(json.dumps(dict(subscribe=sorted(symbols))))
                yield event({"state":"subscribed"})
                for s in symbols:
                    if s in LATEST:
                        yield event(LATEST[s])
                while True:
                    try:
                        raw = await asyncio.wait_for(ws.recv(),timeout=18)
                    except TimeoutError:
                        yield ": keepalive\n\n"
                        continue
                    try:
                        tick = decode(raw)
                    except (ValueError,DecodeError,KeyError,TypeError,binascii.Error):
                        continue
                    if not tick or tick["symbol"] not in symbols:
                        continue
                    s = tick["symbol"]
                    if tick["timestamp"]<LATEST.get(s,{}).get("timestamp",0):
                        continue
                    if len(LATEST)>500:
                        LATEST.pop(next(iter(LATEST)))
                    LATEST[s] = tick
                    yield event(tick)
        except (WebSocketException,OSError,TimeoutError):
            yield event({"state":"fallback"})
            await asyncio.sleep(15)
