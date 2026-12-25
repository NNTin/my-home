# MCP server: design

Built: the MCP server that reads, with its own authorization server, access keys, the Connect AI page and the
viewer in the chat. [../mcp.md](../mcp.md) describes it. Still a plan: the scopes and tools below.

## What the plan builds on

- **A scope is data on the tool**, checked once, in the registry (`apps/api/src/mcp`). A new tool is a new file
  and, when it reaches other data, a new scope in `packages/shared/src/access/scopes.ts`.
- **The MCP layer is thin.** Tools contain no SQL and no geometry: an answer comes from the api's `read` folder.
- **A scope that writes starts unticked** on the consent page, whatever the program asked for.
- **A write goes through `write`** and the existing stores, with the grant's principal as the actor and
  `actorName` `mcp:<client name>`, so history and undo work as for the app.

## The scopes

| Scope             | Kind  | Grants                                                                                                             |
| ----------------- | ----- | ------------------------------------------------------------------------------------------------------------------ |
| `furniture:write` | write | placing, moving and removing furniture: drafts on the environment, exported into the seed by pull request as today |
| `photos:read`     | read  | photo metadata and photo requests; never image bytes                                                               |
| `notes:write`     | write | creating, changing and deleting notes                                                                              |

## The tools

- **`furniture:write`:** `place_furniture`, `move_furniture`, `remove_furniture` through the placement store.
- **`notes:write`:** notes on rooms, uses and types.
- **`photos:read`:** photo metadata (id, room, tags, date) and photo requests; image bytes stay a separate
  decision.
- **More reading under `home:read`:**
  - `list_outdoor` (outdoor areas, outbuildings, fences) and `get_stairs`;
  - `room_fits` (does a piece of w × d fit, and where);
  - `distance` between two uses;
  - MCP resources (`my-home://rooms/{id}`) and prompts.

## Not planned

An entry in a provider's public directory: a private home is not listed.
