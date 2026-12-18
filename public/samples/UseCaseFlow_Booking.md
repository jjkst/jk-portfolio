# Booking — Use-Case Flow

## Purpose

How an owner and their customers use Ruku Bookings end to end: who does what, what the
system must do at each step, and where the documents and the shipped code disagree.
This document is the review gate between the requirement documents and the generated
test cases.

## Evidence Basis

| | |
|---|---|
| Evidence mode | source + documents |
| Application source | `ruku-bookings` (Angular) + `RukuServiceApi` (.NET) |
| Documents ingested | 2 |
| Generated | 2026-11-23 |
| Use cases | 5 |
| Rules cited / inferred | 11 / 2 |
| Open conflicts | 2 |

> **Read the Documents vs. Implementation and Open Questions sections before using this
> document.** Each use case's numbered **Main flow** becomes one UI journey: write every step
> as `Actor does something → what they see`. Its **API checks** become API scenarios, written
> the same way: `Actor does something → what the API answers`, using the words in **Terms**. Anything tagged `(inferred — …)` has not been verified against an artifact.
> This document is the review gate: a wrong rule costs minutes here and days downstream.

## Actors

| Actor | Who | Role | How they get in |
|---|---|---|---|
| **Owner** | Runs the business; publishes services and opening hours | `Admin` / `Owner` | Signs in at `/login` |
| **Customer** | Books appointments | `Subscriber` | Registers at `/login` |
| **Guest** | Anyone not signed in | — | Sent to `/login` from any booking screen |

## Terms

What the use cases call things, and what the code and API call them.

| In this document | In the code | API |
|---|---|---|
| **booking** | `Schedule` | `/api/schedules` |
| **window** | `Availability` | `/api/availabilities` |
| **slots** | `Timeslots` | `/api/availabilities/timeslots` |
| **service** | `Service` | `/api/services` |
| **account** | `User` | `/api/users` |

## The Big Picture

```mermaid
flowchart LR
    subgraph O[Owner]
        O1[Sign in] --> O2[Launch service]
        O2 --> O3[Open availability<br/>dates + service + slots]
        O4[Review all bookings]
    end
    subgraph C[Customer]
        G[Guest] -->|guard| L[/login/]
        L --> C1[Register]
        C1 --> C2[Pick date] --> C3[Pick service] --> C4[Pick slot] --> C5[Book]
        C5 --> C6{Change plans?}
        C6 -->|Edit| C7[Reschedule]
        C6 -->|Delete| C8[Cancel]
    end
    O3 -. makes bookable .-> C2
    C5 -. appears in .-> O4
    C7 -. appears in .-> O4
```

---

## UC1 — Customer books a service the owner published

**Goal:** a customer gets an appointment.
**Preconditions:** the owner has launched Website Audit and opened 10–20 Jan with 9 AM and 10 AM, and the customer has registered.
**Depth:** smoke

**Main flow**
1. Customer opens Schedule Manager → only dates from 10 to 20 Jan can be picked.
2. Customer picks 15 Jan → only Website Audit is offered.
3. Customer picks Website Audit → only 9 AM and 10 AM are offered.
4. Customer enters their name, picks 9 AM, adds a note and clicks *Add Schedule* → "Schedule Added Successfully!" is shown and the booking appears in their list.
5. Owner opens Schedule Manager → the booking is listed for 15 Jan at 9 AM.

**API checks**
1. Guest lists the bookings → the response is 401.
2. Customer books Website Audit on 15 Jan at 9 AM → the response is 201.

```mermaid
sequenceDiagram
    actor Customer
    participant UI as Angular UI
    participant API as RukuServiceApi
    actor Owner
    Customer->>UI: Pick 15 Jan
    UI->>API: GET /availabilities/services?date=2027-01-15
    API-->>UI: [Website Audit]
    Customer->>UI: Pick Website Audit
    UI->>API: POST /availabilities/timeslots
    API-->>UI: [9 AM, 10 AM]
    Customer->>UI: Pick 9 AM, Add Schedule
    UI->>API: POST /schedules (uid stamped from JWT)
    API-->>UI: 201 Created
    UI-->>Customer: "Schedule Added Successfully!"
    Owner->>UI: Open Schedule Manager
    UI->>API: GET /schedules
    API-->>UI: all bookings (privileged role)
```

**Rules**

| # | Rule | Source |
|---|---|---|
| 1 | Booking screens require a signed-in user; guests are sent to `/login`. | `auth.guard.ts` |
| 2 | Only dates inside an availability window can be picked. | `schedule-manager.component.ts` |
| 3 | Services and slots offered are those of the window covering the picked date. | `AvailabilitiesController.cs` |
| 4 | The server stamps each booking with the signed-in user's uid. | `SchedulesController.cs` |

---

## UC2 — Customer reschedules

**Goal:** move an appointment to another slot.
**Preconditions:** the customer has a 9 AM booking on 15 Jan for Website Audit.
**Depth:** regression

**Main flow**
1. Customer clicks *Edit* on the booking → the form loads it and the button reads *Update Schedule*.
2. Customer picks 10 AM instead of 9 AM and clicks *Update Schedule* → "Schedule Updated Successfully!" is shown and the booking shows 10 AM.
3. Owner opens Schedule Manager → exactly one booking is listed for 15 Jan, now at 10 AM.

**API checks**
1. Customer moves their booking to 10 AM → the response is 200.

**Rules**

| # | Rule | Source |
|---|---|---|
| 5 | Editing updates in place and never creates a second booking. | Booking_Spec.pdf p.11 |
| 6 | A customer can edit only their own bookings. | `SchedulesController.cs` |

---

## UC3 — Customer cancels and the slot reopens

**Goal:** give up an appointment so someone else can take the slot.
**Preconditions:** the customer has a 9 AM booking on 15 Jan for Website Audit.
**Depth:** regression

**Main flow**
1. Customer clicks *Delete* on the booking and confirms → "Schedule deleted successfully!" is shown and the booking leaves their list.
2. Owner opens Schedule Manager → the booking is no longer listed.
3. Customer picks 15 Jan and Website Audit → 9 AM is offered again.

**API checks**
1. Customer cancels their booking → the response is 204.
2. Customer cancels their booking, then asks for the Website Audit slots on 15 Jan → 9 AM is offered again.

**Rules**

| # | Rule | Source |
|---|---|---|
| 7 | A cancelled slot becomes bookable again. *(inferred — follows from rule 8)* | — |

---

## UC4 — Two customers want the same slot

**Goal:** a second customer books without seeing or taking the first customer's slot.
**Preconditions:** Alice and Bob have registered, and the owner has opened 15 Jan for Website Audit with 9 AM and 10 AM.
**Depth:** regression

**Main flow**
1. Alice books 9 AM on 15 Jan for Website Audit → "Schedule Added Successfully!" is shown.
2. Bob opens Schedule Manager → Alice's booking is not in his list.
3. Bob picks 15 Jan and Website Audit → only 10 AM is offered.

**API checks**
1. Alice books Website Audit on 15 Jan at 9 AM, then Bob asks for the Website Audit slots on 15 Jan → only 10 AM is offered.
2. Alice books Website Audit on 15 Jan at 9 AM, then Bob books Website Audit on 15 Jan at 9 AM → the response is 409 SLOT_TAKEN.
3. Alice books Website Audit on 15 Jan at 9 AM, then Bob lists the bookings → Alice's booking is not listed.

**Alternate flow:** Bob submits 9 AM from a stale page → rejected as already taken.

```mermaid
sequenceDiagram
    actor Alice
    actor Bob
    participant API as RukuServiceApi
    Alice->>API: POST /schedules (15 Jan, 9 AM)
    API-->>Alice: 201 Created
    Bob->>API: GET /schedules
    API-->>Bob: only Bob's bookings
    Bob->>API: POST /availabilities/timeslots (15 Jan)
    rect rgba(220, 38, 38, 0.15)
    API-->>Bob: [9 AM, 10 AM] (code: taken slot still offered)
    end
    Note over Bob,API: Documented: [10 AM] only (see conflict 1)
```

**Rules**

| # | Rule | Source |
|---|---|---|
| 8 | A slot holds one booking. | Booking_Spec.pdf p.9 |
| 9 | A customer sees only their own bookings; owners see all. | `SchedulesController.cs` |

---

## UC5 — Owner opens an overlapping availability window

**Goal:** the owner can't publish two windows for the same dates, and knows why.
**Preconditions:** the owner has a Website Audit window from 10 to 20 Jan.
**Depth:** regression

**Main flow**
1. Owner adds a Website Audit window from 18 to 25 Jan → "Availability Dates collide with existing availability." is shown.
2. Owner checks the availability list → only the 10–20 Jan window is listed.

**API checks**
1. Owner adds a Website Audit window from 18 to 25 Jan at 9 AM → the response is 409 DUPLICATE_AVAILABILITY.
2. Customer adds a Website Audit window from 21 to 22 Jan at 9 AM → the response is 403.

```mermaid
flowchart TD
    A[Owner submits window] --> B{Start after today?}
    B -->|No| X1[400 past date]
    B -->|Yes| C{End after start?}
    C -->|No| X2[400 end before start]
    C -->|Yes| D{Overlaps existing window?}
    D -->|Yes| X3[409 dates collide]
    D -->|No| OK[201 Created]
```

**Rules**

| # | Rule | Source |
|---|---|---|
| 10 | Windows must start after today and end after they start. | `AvailabilitiesController.cs` |
| 11 | Windows may not overlap. | `AvailabilitiesController.cs` |
| 12 | Only owners manage services and availability. | Access_Matrix.xlsx p.2 |
| 13 | A day with no services shows nothing to book. *(inferred — documents are silent)* | — |

---

## Documents vs. Implementation

Every row where the requirement documents and the shipped code do not say the same thing.
Nothing here is resolved by this document — each row is a question for a named human.

| # | Rule / field | Documented | Implemented | Source | Status |
|---|---|---|---|---|---|
| 1 | Slot capacity | one booking per slot | taken slots stay offered; double booking accepted | Booking_Spec.pdf p.9 vs `AvailabilitiesController.cs` | ⚠ CONFLICT |
| 2 | Who manages services and availability | Owner / Admin only | any signed-in user | Access_Matrix.xlsx p.2 vs `AuthenticatedUser` policy | ⚠ CONFLICT |
| 3 | Placeholder services when a date has none | absent | three hard-coded services shown | `schedule-manager.component.ts` | UNDOCUMENTED |

Status vocabulary: `⚠ CONFLICT` (both sides state a value and they differ) ·
`NOT IMPLEMENTED` (documented, absent from source) ·
`UNDOCUMENTED` (in source, absent from the documents) · `AGREED` (both, matching).

## Open Questions

| # | Question | Blocks |
|---|---|---|
| 1 | Is a slot exclusive to one customer? The spec says yes; the code allows double booking. | UC4 |
| 2 | Should customers be able to manage services and availability? | Access coverage (no UC yet) |
| 3 | What should a customer see on a date with no services? | UC1 step 2 |
