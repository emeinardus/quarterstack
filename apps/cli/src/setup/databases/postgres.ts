// SPDX-License-Identifier: AGPL-3.0-only
import { isUnencryptedRemote } from "@quarterdeck/db";
import { SetupAbort, type DatabaseOption } from "../types";

/** Any PostgreSQL: self-hosted, or a managed one whose connection string you already have. */
export const postgres: DatabaseOption = {
  id: "postgres",
  label: "PostgreSQL – I have a connection string",
  serverlessCapable: true,
  async collect({ prompt }) {
    const url = await prompt.secret("Connection string (postgres://user:password@host:5432/db)");
    if (!/^postgres(ql)?:\/\//.test(url)) throw new SetupAbort("The connection string must start with postgres:// or postgresql://");
    if (isUnencryptedRemote(url)) prompt.out("Note: this connection is not encrypted. Add ?sslmode=require to the link, unless both machines share a private network (docs: Database).");
    return url;
  },
};
