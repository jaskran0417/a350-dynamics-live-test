# A350 Dynamics

**A350 Dynamics** extends the Airbus A350-1000 in **Aerofly FS Global for Android**, building on the original purchased aircraft DLC.

## Features

The modification adds interconnected fuel-delivery models, including pumps, valves, transfer, crossfeed, jettison, fuel-temperature behavior and engine fuel starvation. It also expands hydraulic pressure and braking behavior, wheel and brake temperatures, electrical dependencies, flight-control responses, landing-gear logic, and ECAM cautions, memos and procedures. The original simulator GPWS warnings are retained.

## Public A350 Dynamics v1.1

A350 Dynamics v1.1 is the latest public Android systems extension. Older posts in the development forum mentioning missing custom ECAM messages or incomplete feature wiring refer to earlier builds. The public release includes the interconnected advertised systems and custom ECAM warnings, cautions, memos and procedures. The One-Step Patcher integrates these with the user's own original A350 checklist inside a single TME; no separate checklist replacement is required. Indications appear only when their triggering conditions are met, not continuously during normal flight. New reports and improvements remain welcome.

## Known gravity-extension behavior

During gravity landing-gear extension, **L/G NOT LOCKED DOWN** and its associated ECAM procedure may appear briefly while the nose gear is still extending. In the reported tests, the indication clears automatically once the nose gear is downlocked. A warning that persists after downlock should be reported.

## Supported platform and original files

**Android only.** A350 Dynamics v1.1 is intended for Aerofly FS Global on Android. **Do not download or install this release for PC or iOS.** This project does not promote, endorse, recommend or provide instructions for modifying, patching, replacing or redistributing original Aerofly application or DLC files on any platform. The supported Android procedure uses a separate optional override TME alongside the unchanged purchased A350-1000 DLC.

## Public releases and version history

The website's **Releases & Changelog** page is an informational catalog of publicly released versions, their features, changes, dates and known behaviors. The v1.0 release-history entry has **no download link**. Older versions remain visible as release notes only when a new version is published.

The separate **One-Step Patcher** serves only the latest approved public release, currently v1.1. Users may select either the original purchased A350 checklist/DLC (first installation) or a previously generated full A350 Dynamics TME (updating). The patcher checks the earlier public release archive entries and hashes and reuses its combined checklist when it matches the latest release, then builds one complete replacement TME. If a future release modifies checklist definitions, publishing that release requires an approved checklist-to-checklist upgrade patch for previous versions to avoid repeating the original extraction step. No complete DLC checklist is hosted or transmitted. Only the latest approved version can be built; older versions remain release notes only.

## v1.1 release notes

- **Cold & Dark control-surface resting positions:** Elevators, inner/outer ailerons, and rudder have updated unpowered preset positions.
- **Stock A350 FMC EFOB correction:** The original A350 DLC's FMC could estimate destination EFOB incorrectly. A350 Dynamics v1.1 corrects that **stock aircraft calculation path**, feeding the mod-linked cockpit FOB into fuel prediction and displaying its predicted destination fuel output. This does not describe a regression introduced by the mod.

The builder now confirms the selected filename, source size, verification result, and the completed TME download filename. Original input and earlier complete A350 Dynamics TME input are both validated locally; no selected file is uploaded to the website.\n\nThe combined ECAM checklist is unchanged from v1.0. Existing v1.0 users can select their previously generated full TME to reuse the verified checklist and build one complete v1.1 replacement. First-time users can still select the original DLC or checklist. A static package-integrity check does not substitute for simulator testing.

## Build and install

Open the [A350 Dynamics website](https://jaskran0417.github.io/a350-dynamics-live-test/) and choose **One-Step Patcher**. First-time users select the original A350 checklist or purchased DLC; returning users select their previous complete A350 Dynamics TME. The builder verifies the input and produces a single complete TME for the latest approved release. The current public release is v1.1.

Follow the illustrated Android installation guide to place the generated TME beside your original DLC. The purchased DLC is not modified, and its original checklist is processed locally in your browser.

*Unofficial community project; not affiliated with IPACS, Airbus or any airline.*
