# Client-review search interpretation

GPT interprets every nonempty natural-language submission using the live public filter catalog for both program types. Its structured output uses enums generated from that catalog. There is no application synonym dictionary, regex phrase interpreter, model-output rewrite, or offline keyword fallback.

Deterministic code validates the output schema, selected program type, option membership, numeric bounds, mutually exclusive flags and unrepresented requirements. It then applies the chosen filters through the existing read-only listing API. Payment-category expansion, API request limits, pagination, provider-backed matching and map locations remain retrieval logic, not natural-language interpretation.

GPT must flag requirements it cannot faithfully express, including unsupported exclusions or AND requirements within an OR-only filter. A model or catalog failure preserves the original query and presents retry/manual-filter guidance; it cannot become a broad search or a false zero-result claim. Empty-text submissions can apply explicitly selected filters without GPT.

Parser versions invalidate older interpretations. Structured location and program-name keywords remain separate in API requests, even when both appear in the search field. Filter chips stay removable without reintroducing removed criteria.

Tests cover catalog-derived choices, dynamically added labels, invalid choices, per-type validation, model failures, transport and matching. Natural-language paraphrases are evaluated against the hosted GPT model before updating the client alias; they are evaluation examples, not runtime rules.

City-only locations are complete searches. GPT retains the locality without inventing a state, and retrieval matches the public city across all states. An explicit state narrows the same city filter. This uses the existing result cards and editable tags; there is no city confirmation flow. Provider names remain separate, and other selected requirements remain in force.
