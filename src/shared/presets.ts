import type { CompanyPreset } from './types';

export const COMPANY_PRESETS: CompanyPreset[] = [
  {
    id: 'biswaz-interior',
    name: 'BISWAZ INTERIOR & HOME PLAN',
    shortName: 'Biswaz Interior',
    category: '3D Home Plans, Architecture & Interior Design',
    location: 'Anandapally, Karimpur, Nadia, WB',
    tagline: 'Vastu-compliant 3D Home Plans, Exterior Elevation & Turnkey Interiors',
    services: [
      '2D & 3D Home Plan Layouts',
      'Modern Exterior Elevation Render',
      'Modular Kitchen & False Ceiling',
      'Complete Turnkey Home Interiors',
    ],
    toneGuidance:
      'Warm, trustworthy architectural advisor tone. Highlight Vastu-friendly space planning, crisp 3D walkthroughs, and transparent per-sq-ft packages.',
    defaultOffer:
      'Get your 3D Front Elevation + Vastu Floor Plan consultation this week with complimentary interior layout revision.',
    sampleMediaLabel: '3D_Duplex_Home_Plan_Brochure.pdf',
    sampleMediaPath: 'D:\\AI\\WHATSAPP AUTOMATION\\media\\3D_Duplex_Home_Plan_Brochure.pdf',
    sampleMediaType: 'pdf',
  },
  {
    id: 'super-marble-karimpur',
    name: 'SUPER MARBLE KARIMPUR',
    shortName: 'Super Marble',
    category: 'Tiles, Italian Marble, Granite & Sanitaryware',
    location: 'Karimpur Showroom, Nadia',
    tagline: 'Direct Factory-Rate Italian Marble, Vitrified Tiles, Granite & Bathware',
    services: [
      'Italian & Makrana Marble Slabs',
      'GVT / PGVT Large Format Tiles',
      'Kitchen Countertop Granite',
      'Branded Sanitaryware & CP Fittings',
    ],
    toneGuidance:
      'Friendly local showroom owner tone. Mention direct wholesale pricing in Karimpur, fresh stock arrival, and live showroom walkthrough.',
    defaultOffer:
      'Fresh Italian finish 4x2 vitrified tiles and kitchen granite lot arrived at Karimpur showroom — visit for direct builder rates.',
    sampleMediaLabel: 'Italian_Marble_New_Arrival.jpg',
    sampleMediaPath: 'D:\\AI\\WHATSAPP AUTOMATION\\media\\Italian_Marble_New_Arrival.jpg',
    sampleMediaType: 'image',
  },
  {
    id: 'hs-fit-club',
    name: 'H&S FIT CLUB',
    shortName: 'H&S Fit Club',
    category: 'Gym Memberships & Transformation Offers',
    location: 'Karimpur, West Bengal',
    tagline: 'Strength Training, Fat-Loss Coaching & Personal Transformation Studio',
    services: [
      '90-Day Body Transformation Batch',
      'Certified Personal Training',
      'Cardio & Strength Zone Access',
      'Customized Indian Diet Guidance',
    ],
    toneGuidance:
      'Energetic, motivating, friendly local fitness coach tone. Keep it encouraging without sounding pushy.',
    defaultOffer:
      'New morning & evening transformation batch opening at H&S Fit Club Karimpur — book a complimentary 1-day trial session.',
    sampleMediaLabel: 'HS_Fit_Club_Transformation_Reel.mp4',
    sampleMediaPath: 'D:\\AI\\WHATSAPP AUTOMATION\\media\\HS_Fit_Club_Transformation_Reel.mp4',
    sampleMediaType: 'video',
  },
  {
    id: 'biswaz-growth-academy',
    name: 'BISWAZ GROWTH ACADEMY',
    shortName: 'Biswaz Growth',
    category: 'B2B AI Automation & Multi-Agent Setup',
    location: 'Kolkata / Remote Pan-India',
    tagline: 'Done-For-You AI Agents, WhatsApp Lead Funnels & Business Automation',
    services: [
      'WhatsApp & CRM Lead Automation',
      'Multi-Agent AI Workflow Setup',
      'Content & Reel Automation Pipelines',
      '1-on-1 Founder AI Systems Audit',
    ],
    toneGuidance:
      'Crisp, consultative B2B founder tone. Emphasize time saved, faster lead response, and practical ROI without hype.',
    defaultOffer:
      'Automate 80% of your WhatsApp lead follow-ups and daily client updates with our Multi-Agent Setup — 15-min live demo available.',
    sampleMediaLabel: 'AI_MultiAgent_CaseStudy.pdf',
    sampleMediaPath: 'D:\\AI\\WHATSAPP AUTOMATION\\media\\AI_MultiAgent_CaseStudy.pdf',
    sampleMediaType: 'pdf',
  },
  {
    id: 'jobwala-eit',
    name: 'JOBWALA / EIT',
    shortName: 'Jobwala / EIT',
    category: 'Overseas Jobs & Work Permits',
    location: 'Kolkata & Gulf / Europe Desk',
    tagline: 'Verified Overseas Placements, Skill Trade Hiring & Work Permit Processing',
    services: [
      'Gulf & European Work Permits',
      'Skilled Technical & Hospitality Hiring',
      'Document Verification & Visa Filing',
      'Direct Client Interview Scheduling',
    ],
    toneGuidance:
      'Clear, reassuring, transparent placement counselor tone. Focus on verified employers, clear documentation steps, and scheduled interviews.',
    defaultOffer:
      'Verified Gulf & Europe work permit openings for technical, driver, and hospitality roles — reply with your CV for free eligibility check.',
    sampleMediaLabel: 'Overseas_Hiring_Bulletin.pdf',
    sampleMediaPath: 'D:\\AI\\WHATSAPP AUTOMATION\\media\\Overseas_Hiring_Bulletin.pdf',
    sampleMediaType: 'pdf',
  },
];

export function getCompanyPresetById(id?: string): CompanyPreset {
  return COMPANY_PRESETS.find((p) => p.id === id) ?? COMPANY_PRESETS[0];
}
