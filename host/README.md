# Host

A thin program over the engine with every module on (ORTAK section 18), not in the npm package.
It is built from the engine's sources (`lib/`), so a change shows at once.

- `npm run dev`: the program with a development data folder and a local licence.
- `npm run test:host`: built and driven in Electron: `tests/*.e2e.ts`, the tasks and QA gates.
- `npm run dist:dir`: an unpacked application in `host/dist`, everything it needs inside.
