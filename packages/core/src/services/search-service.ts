// SPDX-License-Identifier: AGPL-3.0-only
import type { UserId } from "../domain/ids";
import { invalid } from "../errors";
import { SEARCH_KINDS, searchTerms, type SearchHit, type SearchIndex, type SearchKind } from "../ports/search";

export class SearchService {
  constructor(private readonly index: SearchIndex) {}

  async search(owner: UserId, query: string, options: { kinds?: SearchKind[]; limit?: number } = {}): Promise<SearchHit[]> {
    if (query.length > 200) throw invalid("q", "query must be at most 200 characters");
    const terms = searchTerms(query);
    if (terms.length === 0) return [];
    const kinds = options.kinds?.filter((k) => SEARCH_KINDS.includes(k));
    return this.index.search(owner, terms, { kinds: kinds?.length ? kinds : undefined, limit: Math.min(Math.max(options.limit ?? 20, 1), 50) });
  }
}
