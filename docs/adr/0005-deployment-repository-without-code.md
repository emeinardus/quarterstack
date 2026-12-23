# 0005: Instances are deployed from a repository without code

**Status:** accepted

**Context.** Web app, backend and database can live at different providers, and people should get new versions easily. A fork as the place to deploy from mixes personal settings with the code, leads to merge conflicts and needs a build for every instance.

**Decision.** A release contains finished files. An instance has a small repository of its own with `quarterstack.yaml` and workflows without logic; `qs` of the pinned version does the work. Where backend and web app go are separate choices from two lists of adapters (`apps/cli/src/deploy/backends`, `frontends`); commands, file format and wizard know only the interface. A `script` adapter covers every system without an adapter of its own. Updates arrive as pull requests that change one line. Forks are for changing the code; `source` points an instance to one.

**Consequences.** `quarterstack.yaml` is an interface: its fields have to stay valid across versions. The workflow files in people's repositories cannot be updated from here, so everything that may change belongs into `qs`.
