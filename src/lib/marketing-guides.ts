export type GuideStepBlock = {
  title: string;
  add: readonly string[];
  get: readonly string[];
  check: string;
};

/** Shared attribution for phase-one preview guides — AI-assisted, not expert-reviewed. */
export const GUIDE_ARTICLE_ATTRIBUTION = {
  author: 'Constructa',
  preparation: 'AI-assisted draft guidance',
  contentUpdatedIso: '2026-11-23',
  contentUpdatedDisplay: '23 November 2026',
} as const;

export type GuideArticle = {
  slug: string;
  title: string;
  summary: string;
  intro: string;
  previewNote: string;
  author: string;
  preparation: string;
  contentUpdatedIso: string;
  contentUpdatedDisplay: string;
  steps: readonly GuideStepBlock[];
  closingChecks: readonly string[];
};

const companyStep: GuideStepBlock = {
  title: 'Company',
  add: [
    'Company name, trading address and logo',
    'Insurance details and accreditations',
    'Specialisms, capability statement and past jobs',
  ],
  get: ['A saved company profile', 'Business details ready to draw into each proposal'],
  check: 'Your company details are current and each past job suits the proposal it appears in.',
};

const briefPriceStep: GuideStepBlock = {
  title: 'Brief and price',
  add: [
    'The job in your own words, with the trades involved',
    'Access, restrictions, assumptions and a likely start date',
    'One-price items, quantities and rates',
  ],
  get: [
    'A job brief',
    'Price lines with a running total',
    'Exclusions and clarifications kept with the job',
  ],
  check: 'The scope, quantities, rates and total are the ones you intend to stand behind.',
};

const programmeStep: GuideStepBlock = {
  title: 'Programme',
  add: [
    'A target start date, or working days from Day 1',
    'How long the job takes',
    'Optional stages and working days',
  ],
  get: [
    'A programme at a glance',
    'A finish date, or a finish day when the start is not known',
  ],
  check: 'The dates, working days and stage order are realistic for this job.',
};

const proposalStep: GuideStepBlock = {
  title: 'Proposal',
  add: ['Payment stages', 'How many days the price is valid for', 'The terms for this proposal'],
  get: [
    'An on-screen preview of the proposal',
    'A PDF marked as a draft. Downloading it sends nothing',
  ],
  check:
    'Read the whole preview. Client response options ask for receipt or a non-binding intention to proceed, and neither is acceptance.',
};

export const GUIDE_ARTICLES: readonly GuideArticle[] = [
  {
    slug: 'how-saved-job-data-connects',
    title: 'How saved job data connects across the job preparation steps',
    summary:
      'Saved brief scope can feed the proposal when you have not replaced it with a detailed scope on Estimating. Price lines and programme stages are still work you enter and review yourself.',
    intro:
      'Constructa keeps one job record. Brief, estimating, programme and proposal tabs read saved fields you control. This note explains what carries from earlier steps and what you still enter yourself, so you can check consistency before sharing.',
    previewNote: 'For people already given preview access. AI assistance is not available in this preview.',
    author: GUIDE_ARTICLE_ATTRIBUTION.author,
    preparation: GUIDE_ARTICLE_ATTRIBUTION.preparation,
    contentUpdatedIso: '2026-11-24',
    contentUpdatedDisplay: '24 November 2026',
    steps: [
      {
        title: 'Brief → estimating',
        add: [
          'Write the job scope and trades on the Brief tab and save.',
          'On Estimating, add price lines, quantities and rates yourself; the app does not auto-build a bill of quantities from the brief alone.',
          'If you save a detailed scope on Estimating, the proposal uses that wording in place of the brief work text.',
        ],
        get: [
          'Saved brief wording you can quote into price lines when you choose.',
          'Estimate lines and totals you entered yourself.',
        ],
        check: 'The descriptions and totals you priced match the scope you intend to show the client.',
      },
      {
        title: 'Estimating → programme',
        add: [
          'Save programme stages and working pattern on the Programme tab yourself.',
        ],
        get: [
          'A saved programme the proposal can read for timing pages.',
        ],
        check: 'Stages and working days are realistic and consistent with how you priced time-related preliminaries.',
      },
      {
        title: 'Programme and estimate → proposal',
        add: [
          'Review proposal sections that pull saved company profile, scope, estimate totals, programme and terms.',
          'Download a draft PDF when you are ready; nothing is sent by downloading alone.',
        ],
        get: [
          'An on-screen preview and draft PDF built from saved job data.',
        ],
        check: 'Read the actual preview and PDF. Client response options record receipt or a non-binding intention — not legal acceptance.',
      },
    ],
    closingChecks: [
      'Scope, price, programme and proposal sections tell the same story for this job.',
      'You checked the exported document yourself; this guide does not replace your review.',
    ],
  },
  {
    slug: 'review-brief-and-price',
    title: 'Review your company profile, brief and price',
    summary:
      'What to add and what to check on company details, scope and price lines before you move on in a product preview.',
    intro:
      'These notes follow the same connected journey as the step-by-step guide on the Product page. Use the link below to open that checklist on the Product page. They are for checking your own work while using an account already set up for this preview.',
    previewNote: 'In this product preview, using an account already set up for this preview.',
    ...GUIDE_ARTICLE_ATTRIBUTION,
    steps: [companyStep, briefPriceStep],
    closingChecks: [
      'Your company details are current and each past job suits the proposal it appears in.',
      'The scope, quantities, rates and total are the ones you intend to stand behind.',
    ],
  },
  {
    slug: 'programme-and-proposal-before-sharing',
    title: 'Check programme and proposal before sharing',
    summary:
      'How to read the programme beside the price and review the on-screen proposal and draft PDF before anything leaves your desk.',
    intro:
      'Use this when the price lines are in place and you are checking timing and the finished proposal. Held items such as live AI assistance, new sign-up, payments and complete photo or consent journeys are not part of this preview.',
    previewNote: 'In this product preview, using an account already set up for this preview.',
    ...GUIDE_ARTICLE_ATTRIBUTION,
    steps: [programmeStep, proposalStep],
    closingChecks: [
      'The dates, working days and stage order are realistic for this job.',
      'Read the whole preview. Client response options ask for receipt or a non-binding intention to proceed, and neither is acceptance.',
      'A PDF marked as a draft. Downloading it sends nothing.',
    ],
  },
  {
    "slug": "estimate-review",
    "title": "Checking an estimate before sharing",
    "summary": "Start with your quantities and rates. Read each description, unit, quantity and rate against the work you intend to include. Constructa organises your figures; it does not measure drawings or price the job for you.",
    "intro": "Start with your quantities and rates. Read each description, unit, quantity and rate against the work you intend to include. Constructa organises your figures; it does not measure drawings or price the job for you.",
    "previewNote": "For people already given preview access. Check your own work before sharing.",
    "steps": [
      {
        "title": "Practical checklist",
        "add": [
          "Keep credits visible. A credit is a deduction or adjustment reducing the price, not a nominated-supplier allowance. Check its sign, description and effect on the total, and confirm it appears where you intend in the proposal.",
          "Review any prime-cost or provisional-sum allowances you have entered separately from credits. Make their descriptions and exclusions clear and check the figures you have entered. This guide does not decide their contractual treatment.",
          "Read preliminaries, overheads, risk and profit alongside the work items. Check whether preliminaries are explicit lines or percentage based. If the programme changes, revisit time-related preliminaries yourself; changing dates does not automatically reprice them."
        ],
        "get": [
          "Your own review of the information you intend to share."
        ],
        "check": "Check the sections and final total independently. Review the VAT treatment against the job and your own verified information. Read the proposal preview and draft PDF before sharing. Downloading the draft PDF sends nothing. This is practical checking guidance, not tax or legal advice."
      }
    ],
    "closingChecks": [
      "Credits, allowances and the final total reflect the work you priced."
    ]
  ,
    ...GUIDE_ARTICLE_ATTRIBUTION
  },
  {
    "slug": "programme-review",
    "title": "Checking a programme before sharing",
    "summary": "Check the working calendar before relying on dates. Working days and calendar days differ; allow for site access, holidays, people and suppliers that affect this job.",
    "intro": "Check the working calendar before relying on dates. Working days and calendar days differ; allow for site access, holidays, people and suppliers that affect this job.",
    "previewNote": "For people already given preview access. Check your own work before sharing.",
    "steps": [
      {
        "title": "Practical checklist",
        "add": [
          "Read the sequence stage by stage. Where work overlaps, review the actual scheduled start and finish dates rather than adding every stage duration together. Use the existing scheduling controls and check any finish-to-start dependencies against the way the job will be delivered.",
          "A stage marked as finishing in the final week is not a critical-path calculation. The marker does not establish float or tell you the consequences of every delay. Review what a slipped activity affects yourself.",
          "Changing the programme does not automatically reprice time-related preliminaries. If the job becomes longer or shorter, revisit those estimate lines and check the revised scope and total before sharing anything."
        ],
        "get": [
          "Your own review of the information you intend to share."
        ],
        "check": "Finally, read the programme as your client or site lead would. Does the order make sense? Are durations realistic? Does the plan include work that has not been priced? Keep the estimate, programme and proposal consistent through your own review."
      }
    ],
    "closingChecks": [
      "Dates and sequence are realistic and consistent with the checked estimate."
    ]
  ,
    ...GUIDE_ARTICLE_ATTRIBUTION
  },
  {
    "slug": "company-profile",
    "title": "Keeping your company profile accurate",
    "summary": "Your company profile helps explain who will do the work. Review the company details, insurance, accreditations, specialisms and past jobs you enter. Constructa does not verify credentials for you; check each statement against your own current records.",
    "intro": "Your company profile helps explain who will do the work. Review the company details, insurance, accreditations, specialisms and past jobs you enter. Constructa does not verify credentials for you; check each statement against your own current records.",
    "previewNote": "For people already given preview access. Check your own work before sharing.",
    "steps": [
      {
        "title": "Practical checklist",
        "add": [
          "Check that the company name, address and logo match your current trading details.",
          "Review insurance and accreditation entries. Describe their current status accurately; do not imply cover or membership you cannot substantiate.",
          "List specialisms that reflect work you actually undertake.",
          "Choose relevant past work rather than presenting every job. Consider similar trades, scale and setting, and describe your own role accurately.",
          "Use project descriptions and images you have permission to use. Do not invent a client quote or testimonial.",
          "Read the profile as it appears in the proposal, not just in the input fields. Check that the examples included suit this job."
        ],
        "get": [
          "Your own review of the information you intend to share."
        ],
        "check": "This guide is for accounts already set up for this preview. Full photo and library journeys remain outside this preview. Check your saved company information and the actual proposal before sharing."
      },
      {
        "title": "Worked example",
        "add": [
          "For a bathroom refurbishment, a comparable residential project may explain your experience more clearly than an unrelated large commercial job. Describe the work and setting factually; do not imply that every future job will have the same result."
        ],
        "get": [
          "Your own review of the information you intend to share."
        ],
        "check": "Describe your own role accurately and use only past-work examples you can substantiate."
      }
    ],
    "closingChecks": [
      "Company statements and past-work examples match current records."
    ]
  ,
    ...GUIDE_ARTICLE_ATTRIBUTION
  },
  {
    "slug": "scope-brief",
    "title": "Writing a clear job brief",
    "summary": "A useful brief explains the work you intend to price. Write it in your own words before relying on the estimate, and keep it consistent with the quantities, rates and programme you enter. A brief does not automatically measure or price the work.",
    "intro": "A useful brief explains the work you intend to price. Write it in your own words before relying on the estimate, and keep it consistent with the quantities, rates and programme you enter. A brief does not automatically measure or price the work.",
    "previewNote": "For people already given preview access. Check your own work before sharing.",
    "steps": [
      {
        "title": "Practical checklist",
        "add": [
          "Describe the areas, trades and result included in the scope.",
          "Note access and restrictions: parking, occupied rooms, working hours and routes for materials and waste.",
          "State assumptions that still need checking. Do not turn an uncertain condition into a claim that an inspection or test has happened.",
          "List exclusions plainly and check that the estimate reflects them.",
          "Identify unknowns and any allowance you have actually entered for them.",
          "Note the likely start and any outstanding material choices, deliveries or client decisions that affect it.",
          "Compare the brief with the proposal preview before sharing. Keep descriptions consistent where you repeat them."
        ],
        "get": [
          "Your own review of the information you intend to share."
        ],
        "check": "This is a practical writing checklist, not contract wording or a guarantee that a brief will prevent disagreements. Access remains limited to accounts already set up for this preview; check the actual information you intend to share."
      },
      {
        "title": "Worked example",
        "add": [
          "“Refurbish the downstairs WC. Access is through an occupied home. Proposed working hours: weekdays, subject to the agreed arrangements. Existing pipe condition needs checking. Sanitaryware selection remains outstanding. The estimate identifies the included work and any allowances.”"
        ],
        "get": [
          "Your own review of the information you intend to share."
        ],
        "check": "Replace the example details with facts for the actual job."
      }
    ],
    "closingChecks": [
      "Scope, assumptions and exclusions match the estimate you intend to share."
    ]
  ,
    ...GUIDE_ARTICLE_ATTRIBUTION
  },
  {
    "slug": "proposal-review",
    "title": "Reviewing a proposal preview and draft PDF",
    "summary": "Read the proposal preview and draft PDF before sharing anything. Downloading a draft PDF sends nothing to the client. Check the actual document you intend to share, including its last page, rather than assuming it matches an earlier draft.",
    "intro": "Read the proposal preview and draft PDF before sharing anything. Downloading a draft PDF sends nothing to the client. Check the actual document you intend to share, including its last page, rather than assuming it matches an earlier draft.",
    "previewNote": "For people already given preview access. Check your own work before sharing.",
    "steps": [
      {
        "title": "Practical checklist",
        "add": [
          "Confirm the client, site and company details.",
          "Compare the scope, assumptions and exclusions with the work you priced.",
          "Read the estimate descriptions, quantities, rates, allowances, credits and total against your checked estimate.",
          "Review how preliminaries and VAT are shown using your own verified information.",
          "Check the programme dates, working days and sequence against the job.",
          "Read the existing payment-stage and validity information you entered; do not assume this guide supplies approved contract terms.",
          "Check headings, page breaks, images and unfinished text throughout the exported document.",
          "If you make a correction, review the updated preview and PDF before using them."
        ],
        "get": [
          "Your own review of the information you intend to share."
        ],
        "check": "Client-response options are separate from draft download. A receipt records receipt; a non-binding intention to proceed is not legal acceptance. This is a document-review checklist, not legal advice, an e-signature service or an automatic-send promise. The preview remains for accounts already set up for this preview."
      },
      {
        "title": "Worked example",
        "add": [
          "For a kitchen refurbishment, compare the scope and exclusions in the preview with the draft PDF. If a description is missing or differs from the estimate, correct it and inspect the revised document before sharing. This example makes no promise about avoiding a dispute or its cost."
        ],
        "get": [
          "Your own review of the information you intend to share."
        ],
        "check": "If you correct a description, inspect the updated preview and PDF."
      }
    ],
    "closingChecks": [
      "The actual exported document matches your checked preview."
    ]
  ,
    ...GUIDE_ARTICLE_ATTRIBUTION
  },
] as const;

export function getGuideArticle(slug: string): GuideArticle | undefined {
  return GUIDE_ARTICLES.find(article => article.slug === slug);
}

export function getAllGuideSlugs(): string[] {
  return GUIDE_ARTICLES.map(article => article.slug);
}
