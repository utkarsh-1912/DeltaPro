# Feature plan

Researched 23 December 2026. DeltaPro competes globally. Nearly every claim below is a vendor describing its own product, and some were read only as search summaries, so treat them as direction, not proof. No rival's live product was opened.

## The global field

| | Deel | Rippling | Remote | HiBob | Workday | Personio | DeltaPro |
|---|---|---|---|---|---|---|---|
| HR records | Yes | Yes | Yes | Yes | Yes | Yes | Yes |
| Contractors | Yes | Yes | Yes | Partners | Partners | ? | Invoices and approval, no payments |
| Payroll in many countries | Yes | Yes | Yes | Partly | Yes | ? | India calculated, others entered by hand |
| Employer of record | Yes | Yes | Yes | Partners | Partners | ? | No. It needs legal entities, not software |
| Shift scheduling | Partly | Yes | ? | ? | Yes | Partly | Yes, with cover, swaps and rest checks |
| Assistant | Yes | Yes | Yes | Yes | Yes | Yes | Yes, plus access for outside assistants |

"?" means not confirmed, not proof that it is missing.

**Deel's path:** contractor payments first (founded 2019), then employer of record and HR records, global payroll in 2022, and in 2026 AI agents, workforce planning and role-based home screens. The lesson is one hard job done well first, then the suite around it. DeltaPro's hard job is the rota.

## Built

| Pattern seen at rivals | In DeltaPro |
|---|---|
| Home as a ranked work queue that says why each item matters (Workday) | `/dashboard`, ordered by deadline, with a reason on every row |
| Worker type, country and location on every person (Rippling, Deel) | Directory profiles and locations |
| Leave rules and holidays per country (HiBob, Remote) | Leave policies, holidays, team calendar |
| Planned beside worked hours, exceptions flagged (Rippling) | Weekly timesheet in the person's timezone |
| Working-time limits that warn or block (Deel) | Limits per team |
| Payroll totals first, then what changed (Deel) | Payroll run review |
| Assistant that prepares a change and waits for a yes (Rippling) | Delta, and the confirmation page for outside assistants |
| Plugin directory by category (Deel) | `/integrations`, with permissions shown before installing |

**Not confirmed at any rival:** showing where teammates' working hours overlap. The directory has it.

## Next

| Priority | Feature | Why | Needs |
|---|---|---|---|
| 1 | More payroll packs, or a payroll partner | Only India is calculated | Official rates and a specialist per country |
| 2 | Installable phone app with push notifications | The most common complaint about rivals | Push service keys |
| 3 | Interface in more languages | Dates, numbers and currency adapt already; the text is English only | Translators |
| 4 | Payment provider for plans and contractor payouts | DeltaPro records payments but doesn't make them | A provider and its checks |
| 5 | Compliance document templates and signatures (expiry reminders are built) | Standard at global rivals | Templates per country, legal review |
| 6 | Data residency choice | European enterprise buyers ask first | A second database region |
| 7 | Overtime approval and pay | Rules differ by country | Legal confirmation |
| 8 | Surveys, helpdesk, hiring | Common in suites | Each its own project |

## Limits used by the guard

Defaults, not legal advice. Working-time rules differ by country and state, so each team can set its own limits and choose whether breaking one blocks publishing.

| Check | Default | Basis |
|---|---|---|
| Hours in a week | 48 | Reported weekly limit under the OSH Code |
| Hours in a day, breaks included | 12 | Reported spread-over limit |
| Rest between shifts | 11 hours | Research links shorter gaps to more fatigue; UK HSE guidance suggests 12 |
| Nights in a row | 4 | UK HSE good practice |

## Sources

- Deel: [first product](https://www.deel.com/blog/celebrating-5-years-of-deel-contractor/), [history (third party)](https://research.contrary.com/company/deel), [changelog](https://www.deel.com/blog/changelog/), [2026 recap](https://www.deel.com/blog/big-deel-recap-2026/), [June 2026](https://www.deel.com/blog/whats-coming-june-2026), [time tracking](https://www.deel.com/solutions/payroll/time-tracking/)
- Rippling: [time and scheduling](https://www.rippling.com/blog/introducing-the-new-rippling-time), [assistant](https://www.rippling.com/blog/introducing-rippling-ai), [global records](https://www.rippling.com/en-AU/products/global/global-hris)
- Remote: [platform](https://remote.com/blog/remote-expands-platform-with-hris-built-to-power-global-teams-from-hire-to-retire), [2026 updates](https://remote.com/blog/whats-new-remote-product-updates-may-july-2026)
- Workday: [new home](https://newsroom.workday.com/2026-10-13-Sana-Is-the-New-Workday-Home-A-Dynamic-Agentic-Experience-Built-to-Finish-the-Work,-Not-Just-Answer-Questions). HiBob: [leave policies](https://help.hibob.com/hc/en-us/articles/4409792243985-Set-up-and-manage-time-off-policies). Personio: [what's new](https://www.personio.com/whats-new/)
- Rippling: [release list](https://releasebot.io/updates/rippling), [AI with context](https://www.rippling.com/blog/ai-that-has-the-context-to-be-useful)
- Zoho People: [what's new](https://www.zoho.com/people/whats-new.html), [Q2 2026 post](https://help.zoho.com/portal/en/community/topic/zoho-people-whats-new-q2-2026)
- greytHR: [MCP launch](https://www.aninews.in/news/business/greythr-launches-greythr-mcp-the-official-connector-that-brings-live-hr-data-into-ai-assistants-such-as-claude-chatgpt-or-gemini20261209142429/), [2026 HR trends](https://www.greythr.com/blog/top-ten-hr-management-trends-in-india/)
- Darwinbox: [Cortex](https://www.businesswire.com/news/home/20260803849149/en/Darwinbox-Launches-Cortex-Its-New-AI-Native-HCM-Platform), [Claude connector](https://www.morningstar.com/news/business-wire/20261111263717/darwinbox-launches-claude-connector-with-280-hr-tools-across-the-employee-lifecycle)
- Keka: [independent review](https://culturro.com/hr-software/hris/keka/), [AI goals](https://help.keka.com/hc/en-us/articles/39946839036433-New-Feature-Generate-Goals-Using-AI)
- Deputy: [what's new](https://whatsnew.deputy.com/). BambooHR and HiBob: [comparison](https://www.thrivesparrow.com/blog/bamboohr-vs-hibob). Personio: [analysis](https://prudos.ai/intelligence/personio-hris-european-market-2026)
- User complaints: [Deputy](https://connecteam.com/reviews/deputy/), [Connecteam and Sling](https://wheniwork.com/blog/connecteam-vs-sling-2026-key-differences-in-scheduling-tools) (both written by competitors), [Sling](https://www.capterra.com/p/142542/Sling/)
- Fatigue: [HSE guidance](https://www.hse.gov.uk/humanfactors/topics/fatigue.htm), [quick returns study](https://pmc.ncbi.nlm.nih.gov/articles/PMC8504543)
- Labour codes: [working hours](https://timesheet.io/en/blog/india-labour-codes-working-hours), [overtime caps](https://tmservices.co.in/overtime-laws-in-india-2025-overtime-pay-rules-under-the-new-labour-codes/)
