"""Optional interoperability smoke check using the official MCP Python SDK.
Install with: python -m pip install mcp httpx
Run after npm start: python scripts/check_sdk.py
"""
import asyncio, os
import httpx
from mcp import ClientSession
from mcp.client.streamable_http import streamablehttp_client

async def check():
    base=os.getenv("BASE_URL","http://127.0.0.1:8080")
    async with httpx.AsyncClient() as http:
        response=await http.post(base+"/api/eval/token",json={"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500})
        response.raise_for_status()
        token=response.json()["token"]
    async with streamablehttp_client(base+"/mcp",headers={"Authorization":"Bearer "+token}) as (read,write,_):
        async with ClientSession(read,write) as client:
            print("Initialized",await client.initialize())
            listing=await client.list_tools()
            assert len(listing.tools)==8
            menu=await client.call_tool("get_menu",{"restaurant_id":"R001"})
            assert not menu.isError and menu.structuredContent["dishes"][0]["id"]=="D0001"
            search=await client.call_tool("search_restaurants",{"max_price":300,"max_eta_minutes":30,"limit":3})
            assert not search.isError and search.structuredContent["dishes"]
            print("PASS: 8 tools, original IDs, typed structured output via official MCP SDK")

if __name__=="__main__":
    asyncio.run(check())
