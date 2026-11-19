# AI service

The AI service turns an admin's plain-language request into a configuration draft. The admin describes a rule ("guests book at most 2 hours"), the core sends that text to the AI service, and the service returns a structured draft that the admin reviews in the normal editor. Admins no longer have to work out which settings to click; they only check that the draft says what they meant.

The service runs a **local decision model**: a model that picks answers from options we give it, rather than generating free text. Why we chose this over an LLM: [D-013 in decisions.md](decisions.md).

## Scope

| Version | Tasks |
| --- | --- |
| v1 | `rule_draft`: plain language → one or more rule drafts ([domain/rules.md](domain/rules.md)) |
| Later | Other configuration, such as resource-type flow config or availability. Each one is a new task; the service itself does not change |

## How it fits

```text
Console ──► core API ──► AI service ──► draft
              │  (internal network only)
              └── validates the draft, checks impact; the admin publishes
```

- **Only the core calls it.** The service is never exposed publicly. Frontends reach it through a core endpoint, so authentication, tenancy and rate limits stay in the core.
- **Stateless.** Each request carries everything the service needs, including the tenant's catalog (sites, resource types, groups). The service has no database and never sees which tenant or product it is serving ([core-boundaries.md](core-boundaries.md)).
- **It proposes, the caller decides.** The service guarantees that its response matches its own contract. Business validation, such as the rule schema, the pricing check for `require_payment` and impact analysis, is the caller's job. The model never publishes anything ([domain/rules.md](domain/rules.md)).
- **One request, one answer.** No multi-turn conversation. When the model is unsure, it says so in `clarifications` instead of guessing.

## How a request is answered

```text
text + catalog
 → 1. Extract   deterministic parsers find candidate values: numbers, durations, hours, day counts (Vietnamese and English)
 → 2. Decide    the decision model answers the task's fixed questions, each from a closed list of options
 → 3. Assemble  the answers become a draft; any answer below the confidence threshold becomes a clarification
```

The decision model only ever **chooses**. Values it can't choose from a fixed list, such as "120 minutes", come from step 1 as candidates, and the model picks among them. A model swap changes step 2 only; the questions (step 2's input) and the assembler stay the same.

## Contract

The service has its own contract, `contracts/ai-service.yaml`, separate from the core's public API. Changes to it follow the same contract-first workflow as [api.md](api.md). The core's endpoint that admins use, `POST /rules/drafts`, lives in `contracts/openapi.yaml` as usual.

| Request field | Meaning |
| --- | --- |
| `task` | Which task to run, e.g. `rule_draft` |
| `locale` | The language of the text, e.g. `vi` or `en` |
| `text` | The admin's request, as typed |
| `catalog` | The options the model may refer to: sites, resource types, resources and groups, each as an `id` and a `name` |

| Response field | Meaning |
| --- | --- |
| `taskVersion`, `modelVersion` | Exactly which questions and which model produced this answer |
| `drafts[]` | The proposed configuration. For `rule_draft`: `scope`, `consequence`, `clauses[]` |
| `clarifications[]` | Questions the model couldn't answer confidently, each with its options |
| `unsupported[]` | Parts of the text no task question covers, e.g. a discount, since pricing rules don't exist yet |
| `trace[]` | Every question asked, the option chosen and its confidence |

Drafts carry **no label and no priority**. The caller writes the label from the clauses (the same plain-language summary the editor shows) and applies its default priority, so neither can drift from what the rule actually does.

## Task: `rule_draft`

The draft uses the condition builder's clauses ([domain/rules.md](domain/rules.md)), not raw JSONLogic. That keeps every draft valid by construction and lets the editor open it like a rule built by hand.

| # | Question | Options |
| --- | --- | --- |
| 1 | What happens when the condition matches? | `deny`, `require_approval`, `require_payment`, none of these |
| 2 | Which scope level? | Tenant, site, resource type, resource |
| 3 | Which target? | Items of that level from the request's `catalog` |
| 4 | Which clauses are present? | One yes/no question per clause type: group, duration, start hour, starts within/after, max active bookings |
| 5 | For each clause present: its mode or operator | The clause's own operators |
| 6 | For each clause present: its value | Groups from the catalog, or values from step 1 |

When the text sets both a lower and an upper bound for one clause type ("at least 1 hour, at most 30 days ahead"), the assembler returns two drafts, one per bound, as the rules doc requires.

## Repo layout

```text
contracts/ai-service.yaml      the service's contract
ai/
├── CLAUDE.md                  loads this guide
├── pyproject.toml
├── service/                   FastAPI app: routes and request/response schemas only
├── engine/                    knows nothing about any one task or model
│   ├── task.py                the task interface: questions → decisions → result
│   ├── extractors/            deterministic value parsers (vi, en)
│   ├── deciders/              decision backends behind one interface (model, heuristic baseline, test double)
│   └── confidence.py          thresholds that turn weak answers into clarifications
├── tasks/
│   └── rule_draft/            questions.yaml, options.py (catalog → options), assemble.py
├── models/manifest.yaml       model name, version and checksum; weights are never in git
├── training/                  offline only: synthetic data, fine-tuning. Not shipped in the image
├── evals/                     datasets and the eval runner
└── tests/
```

**Adding a task** means adding a folder under `ai/tasks/` with its questions, its options builder and its assembler, plus eval data for it. Nothing in `engine/` or `service/` should need to change; if it does, that's a design gap to raise first.

## Models

- Models run **locally on our GPU servers**. Request text and tenant catalogs never leave our infrastructure.
- The first candidate is the multilingual checkpoint of the open-weight Laya decision model. It is only adopted if it passes the spike below. Check its license on the model card before adopting it.
- Weights live in the model store, never in git. `models/manifest.yaml` pins the exact version and checksum; changing it is a reviewed change like any other, and must come with eval results.

## Quality

Quality is measured, not judged by eye. Every dataset has a **train** and a **dev** split, made up mostly of synthetic sentences generated from the clause space and reworded, plus a **test** split written by people (Vietnamese and English) that is never used for training.

| Measure | Bar (test split) |
| --- | --- |
| Correct drafts: every draft matches the expected one exactly | At least 85% |
| Confidently wrong: a draft with no clarification that is still wrong | At most 3% |

"Confidently wrong" is the measure that matters most. A wrong draft that looks certain is the one a reviewer is most likely to wave through.

The bar is the go/no-go for the first spike, and the release gate for every later change: a new model, new questions or new thresholds. Each one ships with eval results in its merge request.

## Libraries

| Concern | Choice |
| --- | --- |
| HTTP | FastAPI, served by Uvicorn |
| Schemas | Pydantic v2 |
| Model runtime | PyTorch + Hugging Face Transformers (ONNX Runtime to be considered for serving) |
| Fine-tuning (`training/` only) | Hugging Face Datasets, Accelerate |
| Environment | uv |
| Lint and format | ruff |
| Tests | pytest |

## Testing

- Unit tests cover the extractors, the assemblers and the options builders. These are deterministic, so their tests are exact.
- Service tests run against the test-double decider. CI never loads a real model.
- Model quality is covered by the evals above, run on demand and in every merge request that changes a model, questions or thresholds.

## Rollout

1. **Spike:** questions, extractors, eval data; measure the heuristic baseline, the untuned model and the fine-tuned model against the bar.
2. **Service:** contract, FastAPI app, GPU image, CI jobs, model manifest.
3. **Core integration:** `POST /rules/drafts` in the core; the console's AI assistant switches from its mock parser to the generated client hook. This needs `core/api`.

## Open questions

- What the service logs. Admins' request text is useful for evals, but may contain personal data.
- Where the model store lives on the demo server and in production.
- Whether request text and corrected drafts are collected, with consent, to grow the test set.
