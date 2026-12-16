"""Server-side Groq transport. Never use a deployment identity or a fallback provider."""
import json
import os
from contextvars import ContextVar
from dataclasses import dataclass, field

URL = "https://api.groq.com/openai/v1/chat/completions"
MODEL = "qwen/qwen3.8-27b"


class GatewayDenied(Exception):
    """Keep provider text, credentials and user content out of logs."""
    def __init__(self,status):
        super().__init__("invalid_key" if status==401 else "access_denied")


@dataclass(frozen=True)
class Gateway:
    token: str = field(default_factory=lambda:os.getenv("GROQ_API_KEY","").strip(),repr=False)
    model = MODEL
    provider = "groq"

    async def chunks(self,client,payload):
        if not self.token:
            raise ValueError("Missing Groq key")
        # Groq strict structured outputs can't stream. Request JSON in the
        # prompt and validate the completed answer and citations in inference.py.
        body = {
            "model":MODEL, "stream":True, "messages":payload["messages"],
            "temperature":payload.get("temperature",0.2),
            "max_completion_tokens":payload.get("max_tokens",1200), "reasoning_effort":"none",
        }
        headers={"Authorization":"Bearer "+self.token,"Accept":"text/event-stream","Accept-Encoding":"identity"}
        async with client.stream("POST",URL,headers=headers,json=body) as response:
            if response.status_code in (401,403):
                raise GatewayDenied(response.status_code)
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
                    chunk=(obj["choices"][0].get("delta") or {}).get("content")
                    if chunk:
                        yield chunk


# None selects local Ollama. A hosted request never falls back to a loopback model.
CLOUD = ContextVar("cloud_gateway",default=None)
