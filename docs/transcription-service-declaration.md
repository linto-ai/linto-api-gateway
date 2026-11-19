# Transcription service declaration

What a transcription service tells the gateway about itself, so that a client
(LinTO Studio) can send a request to the right service without asking the user
to pick one.

The gateway only stores and lists these values (`GET /gateway/services`). The
choice is made by the client: LinTO Studio holds the rules saying which model
takes which request (section 3). A service only says what it is, it declares no
preference.

## 1. How a service declares itself

linto-transcription-service posts its `heartbeat.json` to
`POST <gateway>/gateway/services?type=transcription`. The heartbeat is sent by
the container healthcheck, so it is repeated for as long as the service runs.

| Heartbeat | Effect on the gateway | Response |
| --- | --- | --- |
| First one for this `serviceName` | The service is registered once its healthcheck answers, its route is created | 201 |
| Same declared values as the stored ones | None | 304 |
| Other declared values (**new**, branch `feat/service-declaration`) | The declared values are replaced, the route is untouched | 201 |

The declared values are `model_type`, `language`, `security_level`,
`accoustic` and `model_quality`. The name, host, healthcheck and endpoints are
never changed by a later heartbeat: remove the service
(`DELETE <gateway>/gateway/services?serviceName=<name>`) and let it register
again.

A service whose healthcheck stops answering is removed. It registers again at
its next heartbeat.

Two deployments must not share a `serviceName` with different values: each
heartbeat would replace the declaration of the other.

A service discovered through its Docker labels (swarm) declares the same values
through the environment of its container, under the variable names below.

## 2. Fields

| Payload field | linto-transcription-service variable | Format | Role |
| --- | --- | --- | --- |
| `serviceName` | `SERVICE_NAME` | string, unique on the gateway | Identifier, kept on every transcription made by the service |
| `label.desc` | `GATEWAY_DESCRIPTION` | JSON object by locale, `{"en": "...", "fr": "..."}` | Name shown to the users |
| `model_type` | `MODEL_TYPE` | string naming one of the values of 2.1 | Which model the service runs: the routing and the request depend on it (2.1) |
| `language` | `LANGUAGE` | comma-separated codes, `*` for detection | Languages the service handles (2.2) |
| `security_level` | `SECURITY_LEVEL` | integer, 0 by default | Highest confidentiality level the service may be used for (2.3) |
| `accoustic`, `model_quality` | `ACCOUSTIC`, `MODEL_QUALITY` | string | Listed as they are, not used to choose a service |

The diarization and punctuation sub-services are not part of the heartbeat: the
gateway reads them from `GET <service host>/list-services` every time the
services are listed. Studio considers that a service offers diarization when it
lists at least one diarization sub-service, and speaker identification when the
`info` of the first one holds `"speaker_identification": true`. Studio always
asks the first diarization sub-service listed.

### 2.1 `model_type`

The model family behind the service. Studio recognizes a model by this value
only, whatever the service is named: its routing rules (section 3) and the way
it builds the request both depend on it.

| Value | Model |
| --- | --- |
| `whisper` | Whisper, on the whisper engine or the hf engine |
| `cohere` | Cohere Transcribe (hf engine) |
| `qwen` | Qwen3-ASR (hf engine) |
| `nemo` | NeMo models (Parakeet, Canary, fastconformer) |
| `kaldi` | Kaldi models |

The gateway stores and lists the value as declared. Studio looks for `whisper`,
`cohere`, `qwen` or `nemo` inside it, whatever the case: the `model_type` of
the checkpoint, or its id, is enough.

| Declared `MODEL_TYPE` | Read by Studio as |
| --- | --- |
| `qwen3_asr`, `Qwen/Qwen3-ASR-1.7B-hf` | `qwen` |
| `cohere_asr`, `CohereLabs/cohere-transcribe-03-2026` | `cohere` |
| `Whisper`, `openai/whisper-large-v3-turbo` | `whisper` |
| `voxtral`, `hf`, `kaldi` | no known model |

A value naming none of them is not recognized by any rule: its service only
receives a request when no recognized model can take it. The names Studio
looks for are in `studio-api/lib/transcription/modelTypes.js`.

How Studio builds the request from it:

| Value | Punctuation | Shortest segment asked to the VAD | Number conversion (`convert_numbers`) on the result |
| --- | --- | --- | --- |
| `whisper`, `cohere`, `qwen` | built in, no punctuation sub-service asked | 30 s | not asked |
| `nemo` | built in, no punctuation sub-service asked | 30 s | asked when the language is given |
| any other value | first punctuation sub-service of the service, when it has one | 0 s | asked when the language is given |

The 30 s minimum keeps the VAD from cutting at every pause: the model gets
enough context, and the accuracy and speed of the comparison were measured on
such segments.

### 2.2 `language`

- A comma-separated list of language codes, bare (`fr`) or regional (`fr-FR`).
  Case and region are ignored when matching: a request for `fr-FR` matches a
  service listing `fr`, and the other way around.
- `*` means the service detects the language.
- List what the model handles. The list does not decide between two models:
  the rules of Studio do. It decides three things:
  - which requests the service can take: the languages it lists, and any
    language when it detects;
  - the code it is sent: the one it lists, or `*` for a language it only
    detects;
  - what Studio offers to its users: the languages listed by at least one
    service. A language missing from every list cannot be chosen, only
    detected.
- Between two services of the same model, the one listing the language comes
  before the one only detecting it.

### 2.3 `security_level`

An integer from 0 to 3, 0 when absent. Studio uses 0, 1 and 2, and only sends a
conversation to a service whose level is at least the level the conversation
requires.

## 3. How LinTO Studio chooses

A request naming its service is sent to it, whatever the service declares
beyond its security level. For a request naming none:

1. the services meeting the security level are kept;
2. then the ones able to take the language: the ones listing it and the ones
   detecting it (all of them when none does);
3. then the ones offering the requested diarization or speaker identification,
   when at least one does;
4. among them, the first model of the rule for the request that has a service:

| Request | Models, the preferred one first |
| --- | --- |
| fr, en, de, es, it | `cohere`, `qwen`, `whisper` |
| pt, nl | `cohere`, `whisper`, `qwen` |
| one of these seven languages, with hotwords | `qwen`, `whisper`, `cohere` |
| any other language, or an unknown one | `whisper`, `qwen`, `cohere` |

5. when no model of the rule is among them, the first service of the listing
   is taken, one listing the language before one detecting it.

The recording of a live session is transcribed afterwards with nothing known
about its audio: it is handled as a request for an unknown language.

The rules come from the engine comparison dated 2026-11-12:

- the first model of each row is its recommendation;
- the next ones follow its accuracy figures: Qwen3-ASR ahead of Whisper
  large-v3-turbo in French, English, German and Spanish, level in Italian,
  behind it in Portuguese and Dutch;
- for the other languages it sends to Whisper, never to Qwen3-ASR by choice.
  Qwen3-ASR comes before Cohere Transcribe there because it covers more
  languages and detects them, which Cohere Transcribe cannot.

They live in the Studio API (`studio-api/lib/transcription/routingRules.js`):
changing the preference between models is a change of this file, with nothing
to declare on the services.

The duration of the audio plays no role: the comparison ranks the models the
same on segments of 30 s and of 20 minutes. Neither do `accoustic` and
`model_quality`.

Studio sends no hotwords yet: the hotwords row is ready for when it does.
Cohere Transcribe has no hotwords, hence its last place there.

## 4. Declaration of the current models

| Service | `MODEL_TYPE` | `LANGUAGE` |
| --- | --- | --- |
| Cohere Transcribe (hf engine) | `cohere` | the languages it handles, `*` only if the worker detects the language |
| Qwen3-ASR-1.7B (hf engine) | `qwen` | the languages it handles, `*` only if the worker detects the language |
| Whisper large-v3-turbo (whisper engine) | `whisper` | `*` followed by every language to offer |

Which gives:

| Request | Service |
| --- | --- |
| fr, en, de, es or it | Cohere, then Qwen when Cohere cannot take it, then Whisper |
| pt or nl | Cohere, then Whisper, then Qwen |
| Any other language, or an unknown one | Whisper |
| Session recording | Whisper |

"Cannot take it" means: not running, below the security level, or without the
requested diarization.

## 5. To do in linto-transcription-service

Nothing new in the heartbeat. Only the values:

- `MODEL_TYPE` of the hf services naming `cohere` and `qwen` (`cohere_asr` and
  `qwen3_asr` are enough, see 2.1), of the Whisper service naming `whisper`;
- `LANGUAGE` of each service set as in section 4.

`SERVICE_ORDER` (branch `feat/service-order` of linto-transcription-service) is
not needed: neither the gateway nor Studio reads an order.

## 6. Open points

1. **`MODEL_TYPE` of the hf services.** To confirm what they declare today.
   Until it names `cohere` or `qwen`, Studio does not recognize them: a value
   common to both, such as `hf`, does not tell them apart.
2. **A service whose transcription worker is down is still listed.** Studio
   asks the gateway for the services at every request, and the gateway only
   lists a service whose linto-transcription-service answers. But `/healthcheck`
   always answers, and `/list-services` only covers the diarization and
   punctuation workers. With the Cohere worker down, the seven languages keep
   being sent to it instead of going to Qwen or Whisper. The healthcheck, or
   the listing, should reflect the transcription worker.
3. **Language list of Whisper**: the codes to list, and their form (bare or
   regional), decide what Studio offers to its users.
4. **`LANGUAGE` has other uses in linto-transcription-service**: compatibility
   of the sub-services (`broker/discovery.py`) and formatting of the result
   (`server/formating/formatresult.py`). Check that a list of several codes
   keeps the diarization sub-service compatible and the formatting correct.
