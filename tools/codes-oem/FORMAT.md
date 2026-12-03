# Carmaker-specific trouble codes: data format

Files: `src/codes-oem/<group>.json`, one per make group. Groups: `gm`, `ford`, `stellantis`, `toyota`, `honda`, `nissan`, `hyundai-kia`.
A file whose name starts with `_` (for example `_sample.json`) is ignored by the build; `tools/codes-oem.test.js` uses `_sample.json` as a fixture only.

Each file is a JSON array. Each entry is one code as used by one make group. The same code may appear in several group files with different meanings (P1456 can be a Honda entry and a Ford entry). A code may appear at most once per group.

## Fields

Same fields as the generic codes in `src/codes/*.json`, plus `makes` and `group`.

| Field | Required | Type | Notes |
|---|---|---|---|
| `code` | yes | string | Upper case, `[PBCU][0-3][0-9A-F]{3}`, e.g. `"P1456"`. |
| `group` | yes | string | Must equal the file name: `gm`, `ford`, `stellantis`, `toyota`, `honda`, `nissan`, `hyundai-kia`. |
| `makes` | yes | string[] | Display names exactly as in `src/deep/*.json` `make` fields, e.g. `["Ford","Lincoln","Mercury"]`, `["Chevrolet","GMC","Buick","Cadillac"]`, `["Honda","Acura"]`, `["Toyota","Lexus","Scion"]`, `["Nissan","Infiniti"]`, `["Hyundai","Kia","Genesis"]`, `["Chrysler","Dodge","Jeep","Ram"]`. At least one. |
| `title` | yes | string | The carmaker's name for the code, in plain words (e.g. `"EVAP System Leak (Fuel Tank Side)"`). A trailing make tag such as `"(GM)"` or `"(Honda/Acura)"` is dropped on the page, since every section already names its makes. |
| `plain` | yes | string | 1-3 sentences, plain English: what the computer saw. Say it is the carmaker's meaning. |
| `sys` | yes | string | One of the systems used by generic codes: `Engine`, `Fuel and air`, `Ignition`, `Emissions`, `Transmission`, `Electrical`, `Network`, `Brakes`, `Steering`, `Body`, `Airbags`, `Hybrid`, `Climate`, `Chassis`. |
| `sev` | yes | string | `stop`, `soon` or `check`. Never lower than the generic code would get for the same risk. |
| `common` | no | boolean | `true` puts it on the code lookup page's "Common carmaker codes" list. |
| `symptoms` | yes | string[] | What the driver may notice. |
| `causes` | yes | `{name, how}`[] | Most likely first. `how` is `common` or `possible`. |
| `checks` | yes | string[] | What a shop (or the driver, if safe) tests before replacing parts. |
| `fix` | yes | string | Typical repair once the cause is confirmed. |
| `src` | yes | string[] | At least one real source URL you opened that gives THIS make's meaning (manufacturer manual/bulletin, NHTSA, reputable repair reference). No AI-written content sites. |
| `drive` | stop: recommended | string | "Can I keep driving?" text. If absent the page uses the same system default as generic codes. |
| `urgent_group` | with `urgent_if` | string | Short name of the stop condition, e.g. `brake-warning`, `oil-pressure-light`, `overheat-hot-cap`, `misfire-flashing-cel`, `stall-crank-cam`, `idle-stall`, `limited-power`, `trans-limp`, `trans-pressure`, `gear-position`, `evap-fuel-smell`, `hybrid-power-loss`. Any value works; the box always shows. |
| `urgent_if` | no | string | The red "Stop-driving signs" box. Stop-level codes without it get the same red "Stop driving" box generic stop codes get. Brake, oil-pressure, fuel-leak, steering, airbag, overheat and exhaust-fire codes get the same reviewed boxes as generic codes automatically. |
| `test_first` | no | string | Replaces the standard "confirm before replacing parts" line. |
| `years` | no | `[first, last]` or string | Model years the meaning applies to, e.g. `[1995, 2003]` (shown as "1995–2003 models") or `"1996-2005"`. Needed when one group has two meanings for the same code. |
| `examples` | no | string[] | "Where it shows up" lines (models, engines). |
| `related` | no | string[] | Other codes to link (generic or carmaker). |
| `meta` | no | string | Search description override (155 characters max). |
| `guide` | no | string | A symptom guide id from `src/journeys` to link. |

Use the field names above (the same ones as `src/codes/*.json`: `checks`, `fix`, `src`). Older aliases are still accepted and renamed on load: `sources` -> `src`, `tests`/`test` -> `checks`, `repair` -> `fix`.
Each section's source line reads "Code meaning: carmaker-specific definition, not the SAE standard", then the publishers of `src`. Publisher names come from `src/source-publishers.json`; an unknown host shows as a plain name made from its address.
Do not add `cost`: carmaker codes don't show prices.

## How the site uses it

- Code that exists only as a carmaker code (no generic `src/codes` entry): `/codes/<code>/` is one page with a "Pick your make" list at the top and one section per make group (`#make-<group>`), each with its own urgency, stop-driving box, causes, checks and sources.
- Code that also has a generic meaning (e.g. GM C0035): the generic page keeps its text, and a labeled "On GM vehicles this code means..." section is shown above it.
- Search: `P1456`, `p1456 honda` and `honda code 1456` open `/codes/p1456/#make-honda`. A vehicle chosen on the site (e.g. a Honda) opens and highlights its make's section.

## Example

```json
[
  {
    "code": "P1456",
    "group": "honda",
    "makes": ["Honda", "Acura"],
    "title": "EVAP System Leak (Fuel Tank Side)",
    "plain": "On Honda and Acura vehicles, the computer found a leak in the fuel vapor system on the fuel tank side. The gas cap is the most common cause.",
    "sys": "Emissions",
    "sev": "check",
    "common": true,
    "symptoms": ["Check engine light on", "Usually no change in how the car drives"],
    "causes": [{"name": "Loose or worn gas cap", "how": "common"}, {"name": "Cracked EVAP hose or canister vent valve", "how": "possible"}],
    "checks": ["Tighten or replace the gas cap", "Smoke-test the EVAP system"],
    "fix": "Often a new gas cap; otherwise the leaking hose, valve or canister.",
    "src": ["https://example-manufacturer-source/..."]
  }
]
```
