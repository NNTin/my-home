# MCP

Both environments have MCP on and answer questions about the home
over the Model Context Protocol at `POST /api/mcp` (`docs/mcp.md`). Two ways in:

- **`scripts/mcp.sh`**, for a script or a quick question. It creates an access key of one hour named `mcp.sh`
  (scope `home:read`) through the edge, caches it beside the site token (0600) and calls the endpoint with it:

  ```sh
  scripts/mcp.sh staging tools | jq -r '.[].name'
  scripts/mcp.sh staging call get_home
  scripts/mcp.sh staging call list_furniture '{"query":"fridge"}' | jq '.items[] | {name, roomId, position}'
  scripts/mcp.sh staging call get_room '{"roomId":"souterrain-kitchen"}' | jq '.walls'
  scripts/mcp.sh staging revoke
  ```

  A tool error (an unknown id, an invalid argument) is on stderr with exit 22. Exit 7 means the edge asks for a
  login on `/api/mcp`: its exception is lost, and nothing here can change that (raise an environment issue). The keys show in
  the app's AI access tab as "mcp.sh", granted by nntin-bot, and expire by themselves; `revoke` ends one early.
  `key` prints the key for another program: never write it into a file of the repository or a log.

- **OAuth, like a person**, for an agent that has an MCP client: in Claude Code
  `claude mcp add --transport http --scope user my-home-staging https://home-staging.nntin.xyz/api/mcp`, then
  `/mcp` and "Authenticate". The consent page is behind the edge's sign-in.

The tools only read. A key is a write to the environment's `access` schema, not to the home: it is not test data,
and the check that makes one (`mcp.sh staging check`, the staging check `mcp`) revokes it again, also when it
fails. It deletes nothing: the revoked row stays in AI access until the api purges it. In CI it runs with
`MCP_EDGE: required`: a login on `/api/mcp` fails it (`docs/mcp.md` § For agents). The staging check `mcp-app` and
`mcp-app-host.sh` make a key of their own name in the same way and revoke it.
