"""Lists the first companies and adds one, using only the Python standard library.
Needs CRM_URL, CRM_WORKSPACE and CRM_KEY. Run: python3 examples/crm.py"""
import json
import os
import urllib.request

base = f"{os.environ['CRM_URL']}/api/v1/workspaces/{os.environ['CRM_WORKSPACE']}"


def request(method, path, body=None, headers=None):
    req = urllib.request.Request(
        base + path,
        method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={
            "Authorization": f"Bearer {os.environ['CRM_KEY']}",
            "Content-Type": "application/json",
            **(headers or {}),
        },
    )
    with urllib.request.urlopen(req) as response:
        return json.load(response)


companies = request("GET", "/companies?limit=5")["items"]
made = request("POST", "/companies", {"name": "Python Example Co"}, {"Idempotency-Key": "example-python-company"})
print(f"{len(companies)} companies listed; added {made['name']}")
