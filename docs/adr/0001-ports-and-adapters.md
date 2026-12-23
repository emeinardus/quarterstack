# 1. Ports and adapters with configuration-only composition

Status: accepted

The core (`packages/core`) defines ports for repositories, queue, mail, storage and crypto. Adapters live in their own packages and are chosen in the API's composition root from `quarterstack.env` alone. Business code never imports an adapter. This keeps the backend and database swappable, which is the main requirement of the specification.
