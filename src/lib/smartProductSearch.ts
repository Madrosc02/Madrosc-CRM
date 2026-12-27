export interface SearchableProductLike {
  id?: string;
  brandName?: string;
  composition?: string;
  segment?: string;
  packing?: string;
  manufacturer?: string;
  manufacturerName?: string;
  indicationSummary?: string;
  clinicalUses?: string[];
  searchKeywords?: string[];
}

export interface SmartSearchMatch<T extends SearchableProductLike> {
  item: T;
  score: number;
  matchReason: string | null;
}

interface SynonymRule {
  label: string;
  triggers: string[];
  expansions: string[];
}

const INDIAN_PHARMA_SYNONYMS: SynonymRule[] = [
  {
    label: 'Pain Killer',
    triggers: ['pain killer', 'painkiller', 'dard', 'body pain', 'joint pain', 'analgesic', 'nsaid'],
    expansions: ['aceclofenac', 'diclofenac', 'paracetamol', 'ibuprofen', 'serratiopeptidase', 'nimesulide', 'etoricoxib', 'ortho', 'pain', 'gel', 'tramadol', 'thiocolchicoside'],
  },
  {
    label: 'Zyme Syrup',
    triggers: ['zyme', 'zyme syp', 'gastro zyme', 'enzyme', 'digestion', 'appetite', 'hazma', 'bhookh'],
    expansions: ['fungal diastase', 'pepsin', 'digestive', 'enzyme', 'zyme', 'gastro', 'syrup', 'syp', 'cyproheptadine', 'tricholine'],
  },
  {
    label: 'Gas / Acidity',
    triggers: ['gas', 'acidity', 'acid', 'heartburn', 'gastric', 'ulcer', 'gerd'],
    expansions: ['pantoprazole', 'rabeprazole', 'esomeprazole', 'omeprazole', 'domperidone', 'levosulpiride', 'antacid', 'dsr', 'gastro', 'magaldrate', 'simethicone'],
  },
  {
    label: 'Sugar / Diabetic',
    triggers: ['sugar', 'diabetes', 'diabetic', 'madhumeh'],
    expansions: ['metformin', 'glimepiride', 'vildagliptin', 'sitagliptin', 'dapagliflozin', 'diabet', 'gluco', 'teneligliptin'],
  },
  {
    label: 'BP / Cardiac',
    triggers: ['bp', 'blood pressure', 'cardiac', 'heart', 'cholesterol', 'hypertension'],
    expansions: ['telmisartan', 'amlodipine', 'losartan', 'atorvastatin', 'rosuvastatin', 'metoprolol', 'cardio', 'ramipril', 'aspirin'],
  },
  {
    label: 'Cough / Khansi',
    triggers: ['khansi', 'cough', 'cold', 'jukam', 'sardi', 'allergy'],
    expansions: ['ambroxol', 'dextromethorphan', 'terbutaline', 'guaifenesin', 'levocetirizine', 'montelukast', 'cough', 'expectorant', 'syrup', 'phenylephrine', 'chlorpheniramine'],
  },
  {
    label: 'Antibiotic / Infection',
    triggers: ['antibiotic', 'infection', 'bacterial', 'fever', 'bukhar'],
    expansions: ['cefixime', 'amoxicillin', 'clavulanate', 'azithromycin', 'ofloxacin', 'cefpodoxime', 'linezolid', 'doxycycline', 'antibiotic', 'cef', 'paracetamol'],
  },
  {
    label: 'Syrup',
    triggers: ['syp', 'syrup', 'liq', 'liquid', 'susp', 'suspension'],
    expansions: ['syrup', 'syp', 'susp', 'suspension', 'bottle', 'ml', 'pediatric', 'pediamad'],
  },
  {
    label: 'Tablet',
    triggers: ['tab', 'tablet', 'tablets'],
    expansions: ['tab', 'tablet', '10x10', '10x15', 'alu-alu', 'blister', 'strip'],
  },
  {
    label: 'Capsule',
    triggers: ['cap', 'capsule', 'capsules', 'softgel'],
    expansions: ['cap', 'capsule', 'softgel', 'dsr'],
  },
  {
    label: 'Injection',
    triggers: ['inj', 'injection', 'iv', 'im', 'vial', 'ampoule'],
    expansions: ['inj', 'injection', 'vial', 'amp', 'ampoule', 'iv', 'im'],
  },
  {
    label: 'Ointment / Gel',
    triggers: ['oint', 'ointment', 'gel', 'cream', 'lotion', 'tube'],
    expansions: ['oint', 'ointment', 'gel', 'cream', 'lotion', 'tube', 'gm', 'derma'],
  },
  {
    label: 'Multivitamin / Tonic',
    triggers: ['vitamin', 'multivitamin', 'weakness', 'kamjori', 'tonic', 'energy', 'calcium', 'iron'],
    expansions: ['vitamin', 'vitamad', 'methylcobalamin', 'lycopene', 'calcium', 'iron', 'folic', 'zinc', 'softgel', 'nutra', 'dha', 'protein'],
  },
];

function buildHaystack(item: SearchableProductLike, includeManufacturer: boolean): string {
  const parts = [
    item.brandName || '',
    item.composition || '',
    item.segment || '',
    item.packing || '',
    item.indicationSummary || '',
    ...(Array.isArray(item.clinicalUses) ? item.clinicalUses : []),
    ...(Array.isArray(item.searchKeywords) ? item.searchKeywords : []),
  ];
  if (includeManufacturer) {
    parts.push(item.manufacturer || '', item.manufacturerName || '');
  }
  return parts.join(' ').toLowerCase();
}

/**
 * Multi-word, order-independent, colloquial Indian Pharma smart search utility.
 * Set `includeManufacturer: false` inside Growth & Acquisition (/leads/*) to enforce strict isolation.
 */
export function searchProductsSmart<T extends SearchableProductLike>(
  items: T[],
  rawQuery: string,
  options?: { includeManufacturer?: boolean },
): Array<SmartSearchMatch<T>> {
  const includeManufacturer = options?.includeManufacturer !== false;
  const query = (rawQuery || '').trim().toLowerCase();
  if (!query) {
    return items.map((item) => ({ item, score: 1, matchReason: null }));
  }

  const rawTokens = query
    .split(/\s+/)
    .map((t) => t.trim())
    .filter(Boolean);
  const tokens = rawTokens.length > 1
    ? rawTokens
    : rawTokens.filter((t) => t.length >= 2);

  // Detect matching synonym rules (both full-phrase and per-token)
  const activeRules = INDIAN_PHARMA_SYNONYMS.filter(
    (rule) =>
      rule.triggers.some((trig) => query.includes(trig)) ||
      tokens.some((tok) => rule.triggers.some((trig) => trig === tok || (tok.length >= 3 && trig.includes(tok)))),
  );

  const results: Array<SmartSearchMatch<T>> = [];

  for (const item of items) {
    const haystack = buildHaystack(item, includeManufacturer);
    const brandLower = (item.brandName || '').toLowerCase();
    const words = haystack.split(/[^a-z0-9.]+/).filter(Boolean);
    let score = 0;
    let matchReason: string | null = null;

    // 1. Direct brand prefix / substring match
    if (brandLower.startsWith(query)) {
      score += 140;
    } else if (brandLower.includes(query)) {
      score += 100;
    } else if (haystack.includes(query)) {
      score += 65;
    }

    // 2. Order-independent multi-token & word-initial match
    if (tokens.length > 0 && score === 0) {
      const tokenMatchesWordStart = (tok: string) => words.some((w) => w.startsWith(tok));
      const tokenMatchesAnywhere = (tok: string) =>
        tok.length >= 2 ? tokenMatchesWordStart(tok) || haystack.includes(tok) : tokenMatchesWordStart(tok);

      const matchedPrefixTokens = tokens.filter(tokenMatchesWordStart);
      const matchedTokens = tokens.filter(tokenMatchesAnywhere);
      if (matchedPrefixTokens.length === tokens.length) {
        score += 80;
      } else if (matchedTokens.length === tokens.length) {
        score += 55;
      } else {
        // Only award partial matches for meaningful tokens (>= 2 chars) so single letters like 'd'/'a' don't match every row
        const meaningfulPartial = matchedTokens.filter((tok) => tok.length >= 2);
        if (meaningfulPartial.length > 0) {
          score += meaningfulPartial.length * 18;
        }
      }
    }

    // 3. Synonym-aware colloquial Indian Pharma matching
    for (const rule of activeRules) {
      const hitExp = rule.expansions.some((exp) => haystack.includes(exp));
      if (hitExp) {
        score += 35;
        if (!matchReason) matchReason = `Matched: ${rule.label}`;
      }
    }

    // Only keep items with meaningful relevance
    if (score > 0) {
      results.push({ item, score, matchReason });
    }
  }

  return results.sort((a, b) => b.score - a.score);
}

export function inferClinicalIndications(item: SearchableProductLike): string[] {
  if (Array.isArray(item.clinicalUses) && item.clinicalUses.length > 0) {
    return item.clinicalUses.filter(Boolean);
  }
  if (item.indicationSummary && item.indicationSummary.trim()) {
    return item.indicationSummary
      .split(/[•;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }

  const hay = `${item.brandName || ''} ${item.composition || ''} ${item.segment || ''}`.toLowerCase();
  if (/cefixime|amoxicil|azithro|oflox|cefpodox|antibio/.test(hay)) {
    return [
      'Respiratory tract, ENT & sinus bacterial infections',
      'Urinary tract infections (UTI) & typhoid management',
      'Broad-spectrum empiric coverage for acute outpatient infections',
    ];
  }
  if (/pantop|rabep|esomep|omep|dsr|gastro|diastase|pepsin|zyme/.test(hay)) {
    return [
      'GERD, acid reflux, gastritis & peptic ulcer relief',
      'Nausea, bloating, flatulence & functional dyspepsia',
      'Co-prescription gastro-protection with NSAIDs & antibiotics',
    ];
  }
  if (/telmi|amlod|cardio|atorva|rosuva|bp/.test(hay)) {
    return [
      'First-line hypertension (BP) & cardiovascular risk control',
      'Dyslipidemia & long-term cardiac protection',
      'Chronic daily therapy driving high repeat-order stability',
    ];
  }
  if (/metform|glimep|gluco|diabet|vilda|sita|dapa/.test(hay)) {
    return [
      'Type-2 Diabetes Mellitus glycemic control',
      'HbA1c reduction & insulin resistance management',
      'High-retention chronic refill SKU for physician clinics',
    ];
  }
  if (/aceclo|diclo|para|ortho|gel|pain|serratio/.test(hay)) {
    return [
      'Acute musculoskeletal, joint & post-operative pain relief',
      'Osteoarthritis, rheumatoid inflammation & sprains',
      'Fast-moving chemist counter & orthopedic clinic demand',
    ];
  }
  if (/pedi|cough|ambrox|dextro|monteluk|levocet/.test(hay)) {
    return [
      'Pediatric & adult productive/dry cough relief',
      'Allergic rhinitis, seasonal cold & bronchodilation',
      'Strong monsoon & winter seasonal prescription spikes',
    ];
  }
  if (/derm|cream|fungal|itram|ketocon|clobeta/.test(hay)) {
    return [
      'Topical fungal, eczema & inflammatory dermatoses',
      'Rapid symptomatic itch & rash relief',
      'High-margin dermatology & GP prescription basket',
    ];
  }
  return [
    'Targeted therapeutic support as per composition & physician discretion',
    'Strong repeat prescription potential across GP & specialist clinics',
    'Balanced PCD distributor margin & fast chemist rotation',
  ];
}
