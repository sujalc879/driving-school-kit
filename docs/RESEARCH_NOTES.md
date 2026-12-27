# Research notes (checked 7 Dec 2026)

External facts this design depends on. Each has a source to re-check before you act on it, because platforms change. **Codex: treat this file as given. Don't browse to re-verify unless the user asks. If code behaviour depends on a fact here, cite the section number in a comment.**

## 1. WhatsApp Business Platform

**1.1 One business per WhatsApp account and number.**
- Meta's enforcement (from 15 Jan 2024, as relayed by Vonage) requires every business to have its own WhatsApp Business Account and phone number. One account and number may no longer send on behalf of several businesses, and doing so violates the WhatsApp Business Terms and Messaging Policy.
- The notice's examples are about OTPs, but its FAQ applies it to all customers.
- Source: https://api.support.vonage.com/hc/en-us/articles/10734071339676-WhatsApp-One-WABA-Policy-Enforcement-Jan-2024
- → This is why ADR-009 gives every school its own number.

**1.2 How software companies serve many businesses: Tech Provider + Embedded Signup.**
- A SaaS company registers as a Tech Provider. That requires business verification, then App Review for advanced access to the WhatsApp permissions, then access verification.
- Its customers connect their own accounts through Embedded Signup, and the code from that flow is exchanged for a business token scoped to the client.
- Sources: https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers · https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/overview/

**1.3 Billing.**
- Tech Providers have no credit line. Clients they onboard add their own payment method, and Meta bills them.
- Only Solution Partners can share a credit line. A Tech Provider can partner with one through a Multi-Partner Solution.
- Source: https://developers.secure.facebook.com/documentation/business-messaging/whatsapp/solution-providers/overview/

**1.4 Onboarding limit.** Completing business verification, App Review and access verification raises the limit automatically to 200 new business customers per rolling 7 days. Before that, the limit is lower.
- Source: https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/overview/

**1.5 Coexistence (keep the WhatsApp Business app on the same number).**
- Embedded Signup can onboard a business that already uses the WhatsApp Business app, keeping the app working alongside Cloud API on the same number.
- Messages sent from the app stay free; messages sent through Cloud API are charged.
- Partner documentation says the app must be opened at least once every 13 days.
- Embedded Signup v2 is deprecated as of 15 Oct 2026; use v4.
- Sources: https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users · https://docs.360dialog.com/docs/hub/embedded-signup/whatsapp-coexistence

**1.6 Pricing (India).**
- Meta charges per delivered template message, by category and recipient country.
- From 1 Oct 2026, utility templates sent inside the 24-hour window are charged too. Before that they were free inside the window.
- Published India utility rates differ by source: about ₹0.115 (Jan 2026 card) to ₹0.145 per message, plus 18% GST. Use Meta's official INR rate card.
- Eligible Indian businesses must be on INR billing by 31 Dec 2026.
- Sources: https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing · https://m.aisensy.com/blog/whatsapp-pricing-update-october-2026/ · https://whautomate.com/whatsapp-business-api-pricing-india

**1.7 Messaging limits.**
- Since October 2025 these are set per business portfolio, not per number.
- Partners report a starting limit of 250 unique users per 24 h for an unverified portfolio, rising with verification and quality.
- 250 new students a day is far above what one driving school needs.
- Sources: https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits · https://m.aisensy.com/blog/whatsapp-message-limits-guide/

**1.8 Usernames and BSUID.**
- WhatsApp is adding usernames. Every messages webhook now carries a business-scoped user ID (BSUID) in `user_id`, and a user's phone number may be missing.
- Store the BSUID (`students.wa_user_id`), match on it as well as the phone number, and handle the `user_changed_user_id` system webhook.
- Source: https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids

**1.9 Template categories.** Utility templates that contain promotional content are re-categorised as marketing, which is priced higher.
- Source: https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/utility-templates/utility-templates

**1.10 Graph API version.** Meta's current docs use `v25.0`. Keep it in `META_GRAPH_VERSION`; never hard-code it.

## 2. App stores

**2.1 Google Play.**
- New *personal* developer accounts must run a closed test with ≥ 12 testers opted in for 14 consecutive days before they can apply for production access.
- *Organisation* accounts are widely reported as exempt, but need a D-U-N-S number, which can take up to ~30 days.
- The registration fee is US$25, one time.
- Sources: https://support.google.com/googleplay/android-developer/answer/14151465 · https://www.choicely.com/blog/google-play-12-tester-rule
- → Register as an **organisation** and request the D-U-N-S number in week 1.

**2.2 Apple.** The Apple Developer Program costs US$99 a year. An organisation account needs a D-U-N-S number (the same one works). Plan for App Review on the first submission.

**2.3 Expo.**
- SDK 58 was released on 15 Oct 2026.
- `create-expo-app` writes an `AGENTS.md` into new projects.
- Expo ships an official Codex plugin with Expo skills and the Expo MCP server: `codex plugin add expo@openai-curated`.
- Sources: https://expo.dev/changelog/sdk-58 · https://docs.expo.dev/agents/codex

## 3. India: DPDP Act 2023 and DPDP Rules 2025

- The DPDP Rules were notified on 13 Nov 2025.
- The core obligations apply after 18 months, around **13 May 2027**. These are notice and consent, security safeguards, breach notification, erasure, and children's data with verifiable parental consent (Rule 10).
- Sources: https://www.barandbench.com/view-point/meity-notifies-final-digital-personal-data-protection-rules-2025 · https://www.legal500.com/developments/?p=53484
- **After a breach** (checked 27 Dec 2026). Rule 7: the data fiduciary, for us the school, tells the Data Protection Board and each person concerned without delay, and sends details to the Board within 72 hours. Sources: https://dpdpa.com/dpdparules/rule7.html · https://www.taxmann.com/post/blog/personal-data-breach-intimation-rule-7-dpdp
- **CERT-In** (directions of 28 April 2022, in force since 27 June 2022). Companies report a cyber incident within 6 hours after noticing it, and keep logs for 180 days in India. Sources: https://pib.gov.in/PressReleasePage.aspx?PRID=1820904 · https://www.linklaters.com/en/insights/blogs/digilinks/2022/may/india-new-and-onerous-cyber-security-framework-and-breach-reporting-obligations
- → ADR-017: DOB is required, guardian consent is required for under-18s, and the Terms state that schools are fiduciaries and we are the processor. **Get legal review before launch.**

## 3b. Prisma ORM 7 (ADR-019)

- The generator is now `provider = "prisma-client"`, and `output` is required. The client is no longer generated into `node_modules`, so imports come from the generated path.
- A driver adapter is mandatory: `@prisma/adapter-pg` for PostgreSQL, passed as `new PrismaClient({ adapter })`.
- Datasource URLs (including the shadow DB) live in `prisma.config.ts`.
- With the `pg` adapter there is no connection timeout by default; Prisma 6 used 5 s. Set one explicitly.
- Sources: https://www.prisma.io/docs/guides/upgrade-prisma-orm/v7 · https://www.prisma.io/docs/orm/v7/core-concepts/supported-databases/database-drivers

## 3c. AWS and GitHub Actions (checked 27 Dec 2026)

- **GitHub's sign-in token.** Repositories created after 15 July 2026 have fixed ID numbers in its subject: `repo:OWNER@OWNER-ID/REPO@REPO-ID:environment:NAME`. Many guides still show the form without numbers. A trust rule in AWS needs the new one.
  - Source: https://docs.github.com/en/actions/reference/security/oidc
- **New AWS accounts.** An account on the Free plan can't use everything. After an upgrade to the Paid plan, unused credits stay and are used first.
  - Source: https://aws.amazon.com/free/faqs/
- **Restore of a PostgreSQL database.** The restore commands of RDS switch on the managed master password for Oracle only. CloudFormation does it in a second step. A changed `MasterUsername` in a template creates a new, empty database.
  - Source: the parameter texts in the AWS command line, and https://github.com/aws-cloudformation/aws-cloudformation-resource-providers-rds (archived, branch `master`)
- **Amazon Linux 2023** offers Docker 25 but no Docker Compose. `deploy/aws.yaml` downloads Compose from GitHub with a fixed checksum.
- → ADR-033.

## 4. Codex (how this kit is laid out)

- **AGENTS.md.** Codex reads `AGENTS.md` from `~/.codex`, then from the repo root down to the current folder. Closer files come later and win. The combined size is capped at 32 KiB by default (`project_doc_max_bytes`), so the root file stays short and details go in nested files.
  - Source: https://learn.chatgpt.com/docs/agent-configuration/agents-md
- **Code review rules.** A `## Code Review Rules` section in AGENTS.md is used by Codex code review on GitHub.
- **Skills.** Repo skills live in `.agents/skills/<name>/SKILL.md`, with `name` + `description` front matter, and are loaded on demand.
  - Source: https://developers.openai.com/codex/skills
- **Project config.** `.codex/config.toml` is loaded only when you mark the project as trusted.
  - Source: https://developers.openai.com/codex/config-basic
- **Codex cloud.** Setup scripts run with internet access. The agent phase has internet **off** by default, and secrets are removed before it starts.
  - Source: https://developers.openai.com/codex/cloud/environments
- **ExecPlans.** OpenAI's cookbook pattern for long tasks is a `PLANS.md` that defines the plan format, referenced from AGENTS.md. Our version is `docs/PLANS.md`.
  - Source: https://developers.openai.com/cookbook/articles/codex_exec_plans
- **Models.** Codex models change often. Leave `model` unset and use the default recommended model; raise reasoning effort for planning.
