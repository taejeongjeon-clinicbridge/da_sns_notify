# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

A Chrome Manifest V3 extension loaded unpacked in desktop Chrome and a web dashboard for reservations, pricing, and analytics. Mobile and Chrome Web Store distribution are outside this release.

## Users

ClinicBridge counselors (상담원) who answer foreign patients' Instagram DMs and WhatsApp messages on behalf of partner clinics. They work all day inside the Meta Business Suite inbox (business.facebook.com/latest/inbox), one Business Suite account for now. Customers write mostly in English; counselors write in Korean.

Secondary audience: the roughly six staff who never open the extension but read its new-message alerts in a Slack channel.

## Product Purpose

Meta Inbox Helper (name used in the extension UI) makes the Meta inbox workable for Korean-speaking counselors and keeps new inquiries from being missed:

- R1: posts an alert to Slack when a new Instagram or WhatsApp message arrives (channel always; sender and preview when visible).
- R2–R4: a floating toolbar on each chat bubble to translate it into Korean (DeepL) or copy the original.
- R5: counselors type in Korean and press Send/Enter; the text is translated to the conversation's target language and only the translation is sent.
- R6–R7: quick messages (saved replies) inserted at the cursor, managed with JSON import/export on the options page.

- Records observed inquiries and detection signals separately from Slack. Daily counts use Korea time and deduplicate by account, channel, and displayed name. Names can be shared or change, and background tabs can miss signals. Unmatched badge counts appear separately as an estimate of possible missed inquiries. Gaps in detection signals show periods with incomplete observation.
- The inbox sidebar shows reservations for the conversation the counselor opened. The counselor can register from a selected bubble or pasted text, change status and dates, and edit treatments and amounts. The draft stays in tab memory for that conversation and survives switching conversations and temporarily hiding the sidebar. Closing or reloading the tab, signing out, or changing users clears it.
- The dashboard supports pasted-form registration, reservation search and details, change history, price lists, and inquiry, reservation, and revenue analytics. Counselors manage reservations. Administrators can also delete reservations and edit or import prices. The price copied into a saved reservation stays with it, and the dashboard compares aggregate inquiries and reservations without linking individual records.

Success means counselors can spot inquiries, review reservation details before saving, and send translations safely.

## Positioning

Meta remains the conversation workspace. The extension reads the visible inbox signals and acts on the counselor’s explicit choices. Slack and DeepL requests go directly from the extension and keep working during a dashboard outage or dashboard sign-out. Inquiry reporting and reservations use the signed-in dashboard service.

## Operating Context

- Counselors keep an Instagram tab and/or a WhatsApp tab of the inbox open all day; the tab they work in doubles as the detector. Navigating away from the inbox stops detection.
- Injected UI sits on top of Meta's interface (around a ~400px-wide composer and the message list) and must coexist with Meta's popups and re-renders. Meta's DOM changes without notice.
- One browser is the designated Slack-alert browser; others turn Slack off to avoid duplicate posts.
- Settings (Slack webhook, DeepL key, languages, quick messages, status) live on the extension's options page, opened in a new tab.

## Capabilities and Constraints

- Spec §4 governs data and actions. The extension leaves Meta’s internal APIs, traffic, cookies, and sessions untouched. It reads only the bubble the counselor selects for translation, copying, or reservation entry. It never opens, clicks, scrolls, refreshes, or sends on its own. Meta login, security-check, and CAPTCHA screens stop the inbox functions. Composer edits are limited to R5/R6.
- The dashboard receives inquiry account, channel, name or count, and detection time, plus detection account, time, and open channels. Inquiry previews stay out of dashboard requests. A WhatsApp number shown as a name may reach the dashboard as written. Slack’s phone masking setting applies to Slack.
- Signed-in lookup for the open sidebar sends the account and conversation ID. Reservation parsing sends the selected bubble text or the text the counselor explicitly submits after pasting or editing it. A saved reservation keeps the last parsed source text and the counselor’s submitted fields. The dashboard keeps changes to reservations, and inbox conversation history stays in Meta. Form text and personal details stay out of logs.
- Failure rule for R5: if translation or replacement fails, do not send.
- Plain JavaScript, no build tools or libraries. Injected UI renders in a Shadow DOM under a single fixed host element (`mbx-root`); it reuses one floating toolbar rather than injecting into every bubble.
- Selectors live in one file; when elements cannot be found the extension shows a status rather than failing silently.
- Terminology: 빠른 메시지 (quick messages), 말풍선 (bubble), 감지 담당 탭 (detecting tab), 수신함 (inbox), 번역 전송 (send translation).
- Local development uses the running dashboard server’s memory only. A restart clears its records. Form reading uses a test parser that returns simulated results. Actual AI integration, production sign-in and storage, deployment, and a scheduled automatic visit-completion job are pending. Live inbox checks remain pending.
- Out of scope: multiple accounts, history collection, auto-replies, bulk translation, attachments, Messenger and comment inboxes, mobile.
- Legacy code (`app/`, `web/` viewer, `chrome-extension/`, `mac/`) is frozen: bug fixes only, not a design surface.

## Brand Commitments

- UI language is Korean; product name "Meta Inbox Helper".
- Spec §8-7: when translate-send is on, the composer shows it with an overlaid border drawn by the extension (Meta's element styles are never changed), and the last sent Korean original shows under the composer bar for 5 seconds.

## Evidence on Hand

- Spec of record: `docs/etc/meta-inbox-extension-implementation-spec.md` (v1.9).
- Manual check list: `docs/etc/meta-inbox-extension-manual-checks.md`.
- Icons: `extension/icons/` (16, 48, 128).
- No user research, metrics, or testimonials exist; do not invent them.

## Product Principles

1. Safe by default: when unsure, don't send, don't click, don't read. A missed translation beats a Korean message sent to a patient.
2. Stay out of Meta's way: augment the inbox without breaking or masking it; Meta's UI remains the primary surface.
3. Always say what state you're in: translate-send on/off, target language, detection health, and errors are visible, never silent.
4. Keep everyday reply and reservation actions in the current conversation. Use the web dashboard for reservation search, price management, and analytics.

## Accessibility & Inclusion

No product-specific requirements established. Spec requires injected controls to be real `button` elements with aria-labels and keyboard support (quick-message list: arrows, Enter, Esc).
