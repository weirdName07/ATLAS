"""Vercel AI Gateway transport for the hosted assistant only."""
import json
import os
from contextvars import ContextVar
from dataclasses import dataclass, field

URL = "https://ai-gateway.vercel.sh/v1/chat/completions"
MODEL = "alibaba/qwen3.5-flash"


@dataclass(frozen=True)
class Gateway:
    token: str = field(repr=False)

    @classmethod
    def for_request(cls, request):
        # Vercel injects a short-lived deployment identity on each invocation.
        oidc = request.headers.get("x-vercel-oidc-token") if os.getenv("VERCEL")=="1" else None
        return cls(os.getenv("AI_GATEWAY_API_KEY") or oidc or os.getenv("VERCEL_OIDC_TOKEN") or "")

    async def chunks(self,client,payload):
        if not self.token:
            raise ValueError("Missing gateway identity")
        body = {
            "model":MODEL, "stream":True, "messages":payload["messages"],
            "temperature":0.1, "max_tokens":1200,
            "response_format":{"type":"json_schema","json_schema":{
                "name":"atlas_reply","strict":True,"schema":{
                    "type":"object","additionalProperties":False,
                    "properties":{"answer":{"type":"string"},
                                  "citations":{"type":"array","items":{"type":"integer"}}},
                    "required":["answer","citations"]}}},
        }
        headers={"Authorization":"Bearer "+self.token,"Accept":"text/event-stream","Accept-Encoding":"identity"}
        async with client.stream("POST",URL,headers=headers,json=body) as response:
            response.raise_for_status()
            async for line in response.aiter_lines():
                if not line.startswith("data:"):
                    continue
                data=line[5:].strip()
                if data=="[DONE]":
                    break
                obj=json.loads(data)
                if "error" in obj:
                    raise ValueError("Gateway generation failed")
                if obj.get("choices"):
                    chunk=obj["choices"][0].get("delta",{}).get("content")
                    if chunk:
                        yield chunk


# None selects local Ollama. A hosted request never falls back to a loopback model.
CLOUD = ContextVar("cloud_gateway",default=None)
