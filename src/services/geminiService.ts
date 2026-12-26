// services/geminiService.ts
// Secure thin proxy — routes ALL AI calls through Supabase Edge Function `ai-remark-parser`.
// ZERO browser API keys, ZERO client AI SDK imports.
import { supabase } from '../lib/supabase';
import { Customer, Sale, Remark, Task } from '../types';

type AiTier = 'fast' | 'strategic';

interface ProxyCallOptions {
  tier: AiTier;
  prompt: string;
  systemInstruction?: string;
  responseMimeType?: 'application/json' | 'text/plain';
  responseSchema?: Record<string, unknown>;
  temperature?: number;
  maxOutputTokens?: number;
}

async function invokeAiProxy(options: ProxyCallOptions): Promise<string> {
  const { data, error } = await supabase.functions.invoke('ai-remark-parser', {
    body: {
      action: 'gemini_generate',
      ...options,
    },
  });

  if (error) {
    throw new Error(error.message || 'AI Edge Function request failed.');
  }
  if (data?.error) {
    throw new Error(String(data.error));
  }
  return typeof data?.text === 'string' ? data.text : '';
}

function formatDaysForPrompt(days: number | null | undefined): string {
  if (days === null || days === undefined || !Number.isFinite(days)) return 'Never ordered';
  if (days <= 0) return 'Ordered today (0 days ago)';
  return `${Math.round(days)} days ago`;
}

function safeJsonParse<T>(raw: string, fallback: T): T {
  const trimmed = raw
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();
  if (!trimmed) return fallback;
  try {
    return JSON.parse(trimmed) as T;
  } catch {
    return fallback;
  }
}

export const generateAIPerformanceReview = async (
  customer: Customer,
  sales: Sale[],
  remarks: Remark[],
): Promise<string> => {
  try {
    const salesSummary =
      sales.length > 0
        ? `Recent sales: ${sales
            .slice(0, 5)
            .map((s) => `₹${s.amount.toLocaleString('en-IN')} on ${new Date(s.date).toLocaleDateString('en-IN')}`)
            .join(', ')}.`
        : 'No recent sales.';

    const remarksSummary =
      remarks.length > 0
        ? `Recent remarks: ${remarks
            .slice(0, 3)
            .map((r) => `"${r.remark}" on ${new Date(r.timestamp).toLocaleDateString('en-IN')}`)
            .join('; ')}.`
        : 'No recent remarks.';

    const prompt = `
Analyze the following PCD Pharma franchise partner for an inside-sales representative and provide a concise performance review in markdown format (2-3 short paragraphs, insightful, with a clear next action). Never mention internal costs, purchase rates, net margins, or manufacturer names; refer only to Rate and MRP.

**Partner Data:**
- Name: ${customer.firmName || customer.name}
- Tier: ${customer.tier}
- Location: ${customer.district}, ${customer.state}
- Sales This Month: ₹${customer.salesThisMonth.toLocaleString('en-IN')}
- Average 6-Month Sales: ₹${customer.avg6MoSales.toLocaleString('en-IN')}
- Outstanding Balance: ₹${customer.outstandingBalance.toLocaleString('en-IN')}
- Last Order Recency: ${formatDaysForPrompt(customer.daysSinceLastOrder)}

**Sales History:**
${salesSummary}

**Interaction Remarks:**
${remarksSummary}

**Guidelines:**
- Start with a bold summary heading (e.g., **Gold Tier Star** or **Potential Churn Risk**).
- Evaluate current performance vs 6-month average.
- Highlight overdue/inactivity risks (distinguish "Never ordered" from recent orders).
- Conclude with a single clear **Next Action:** line.
`;

    return await invokeAiProxy({ tier: 'strategic', prompt, temperature: 0.3, maxOutputTokens: 900 });
  } catch (error) {
    console.error('Error generating AI review:', error);
    return '### Analysis Unavailable\nCould not reach the server-side AI service right now. Please try again in a moment.';
  }
};

export const generateAIAnalyticsSummary = async (
  customers: Customer[],
  tasks: Task[],
): Promise<string> => {
  try {
    const totalCustomers = customers.length;
    const totalOutstanding = customers.reduce((sum, c) => sum + c.outstandingBalance, 0);
    const totalSalesThisMonth = customers.reduce((sum, c) => sum + c.salesThisMonth, 0);
    const activeCustomers = customers.filter((c) => c.salesThisMonth > 0).length;
    const neverOrderedCount = customers.filter((c) => c.daysSinceLastOrder === null).length;
    const overdueTasks = tasks.filter((t) => new Date(t.dueDate) < new Date() && !t.completed).length;

    const tierDistribution = customers.reduce(
      (acc, c) => {
        acc[c.tier] = (acc[c.tier] || 0) + 1;
        return acc;
      },
      {} as Record<string, number>,
    );

    const prompt = `
Analyze the following overall Madrosc Pharma CRM data and provide a concise executive summary in markdown with sections for "Key Highlights", "Areas for Attention", and "Recommendations". Never mention internal costs, margins, or manufacturer names.

**Overall CRM Data:**
- Total Partners: ${totalCustomers}
- Active Partners (This Month): ${activeCustomers}
- Never-Ordered Partners: ${neverOrderedCount}
- Total Sales This Month: ₹${totalSalesThisMonth.toLocaleString('en-IN')}
- Total Outstanding Balance: ₹${totalOutstanding.toLocaleString('en-IN')}
- Overdue Tasks: ${overdueTasks}
- Tier Distribution: ${JSON.stringify(tierDistribution)}
`;

    return await invokeAiProxy({ tier: 'strategic', prompt, temperature: 0.3, maxOutputTokens: 1024 });
  } catch (error) {
    console.error('Error generating AI analytics summary:', error);
    return '### Analysis Unavailable\nCould not reach the server-side AI service right now. Please try again in a moment.';
  }
};

export const generateShortAIInsight = async (
  customers: Customer[],
  tasks: Task[],
): Promise<string> => {
  try {
    const totalCustomers = customers.length;
    const totalOutstanding = customers.reduce((sum, c) => sum + c.outstandingBalance, 0);
    const activeCustomers = customers.filter((c) => c.salesThisMonth > 0).length;
    const overdueTasks = tasks.filter((t) => new Date(t.dueDate) < new Date() && !t.completed).length;

    const prompt = `
Provide a single, short, actionable insight sentence for a sales manager. Plain text only, NO markdown, under 25 words. Focus on the most pressing issue or trend.

**Data:**
- Total Partners: ${totalCustomers}
- Active Partners: ${activeCustomers}
- Total Outstanding Balance: ₹${totalOutstanding.toLocaleString('en-IN')}
- Overdue Tasks: ${overdueTasks}
`;

    const text = await invokeAiProxy({ tier: 'fast', prompt, temperature: 0.25, maxOutputTokens: 120 });
    return text.trim() || 'Focus on clearing overdue tasks and following up on outstanding balances to maintain healthy cash flow.';
  } catch (error) {
    console.error('Error generating short AI insight:', error);
    return 'Focus on clearing overdue tasks and following up on outstanding balances to maintain healthy cash flow.';
  }
};

export const generateSalesForecast = async (sales: Sale[]): Promise<string> => {
  try {
    const salesSummary = [...sales]
      .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
      .slice(0, 50)
      .map((s) => `₹${s.amount.toLocaleString('en-IN')} on ${new Date(s.date).toLocaleDateString('en-IN')}`)
      .join('\n');

    const prompt = `
You are a sales analyst AI. Analyze the following historical sales data and provide a concise markdown forecast for the next quarter with sections: "Key Trends", "Next Quarter Forecast" (₹X to ₹Y with reasoning), and "Recommendations". Today's date is ${new Date().toLocaleDateString('en-IN')}.

**Historical Sales Data (last 50 transactions):**
${salesSummary || 'No sales recorded.'}
`;

    return await invokeAiProxy({ tier: 'strategic', prompt, temperature: 0.3, maxOutputTokens: 1024 });
  } catch (error) {
    console.error('Error generating sales forecast:', error);
    return '### Forecast Unavailable\nCould not reach the server-side AI service right now.';
  }
};

export const interpretNaturalLanguageSearch = async (
  query: string,
  customers: Customer[],
): Promise<string[]> => {
  try {
    const safeQuery = query.replace(/[`${}<>]/g, '').trim();
    const prompt = `
You are a CRM search interpreter. Return ONLY a JSON array of matching customer 'id' strings (empty array [] if none match).

**Customer Data Schema:**
- id, name, contact, alternateContact, tier, state, district, salesThisMonth, avg6MoSales, outstandingBalance, daysSinceLastOrder (number or null = never ordered)

**User Query:**
"${safeQuery}"

**Customer List (JSON):**
${JSON.stringify(
  customers.slice(0, 200).map((c) => ({
    id: c.id,
    name: c.firmName || c.name,
    contact: c.contact,
    alternateContact: c.alternateContact,
    tier: c.tier,
    state: c.state,
    district: c.district,
    salesThisMonth: c.salesThisMonth,
    avg6MoSales: c.avg6MoSales,
    outstandingBalance: c.outstandingBalance,
    daysSinceLastOrder: c.daysSinceLastOrder,
  })),
)}
`;

    const raw = await invokeAiProxy({
      tier: 'fast',
      prompt,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'ARRAY',
        items: { type: 'STRING' },
      },
      temperature: 0.1,
    });
    const parsed = safeJsonParse<unknown>(raw, []);
    return Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : [];
  } catch (error) {
    console.error('Error interpreting natural language search:', error);
    return [];
  }
};

export const generateTaskFromRemark = async (
  remarkText: string,
): Promise<{ task: string; dueDate: string } | null> => {
  try {
    const prompt = `
Detect an actionable task from this CRM remark. If found, return JSON {"task": string, "dueDate": ISO-8601 string}. Reference date: ${new Date().toISOString()}. Otherwise return {}.

**Remark:**
"${remarkText.slice(0, 1200)}"
`;
    const raw = await invokeAiProxy({
      tier: 'fast',
      prompt,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          task: { type: 'STRING' },
          dueDate: { type: 'STRING' },
        },
      },
      temperature: 0.1,
    });
    const result = safeJsonParse<{ task?: string; dueDate?: string }>(raw, {});
    if (result?.task && result?.dueDate) {
      return { task: result.task, dueDate: result.dueDate };
    }
    return null;
  } catch (error) {
    console.error('Error generating task from remark:', error);
    return null;
  }
};

export const generateSummaryFromNotes = async (
  notes: string,
): Promise<{ summary: string; actionItems: { task: string; dueDate: string }[] } | null> => {
  try {
    const prompt = `
Analyze these CRM meeting/call notes. Return JSON with:
- "summary": concise markdown summary
- "actionItems": array of {"task": string, "dueDate": ISO-8601 string}
Reference date: ${new Date().toISOString()}.

**Notes:**
"${notes.slice(0, 4000)}"
`;
    const raw = await invokeAiProxy({
      tier: 'fast',
      prompt,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          summary: { type: 'STRING' },
          actionItems: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              properties: {
                task: { type: 'STRING' },
                dueDate: { type: 'STRING' },
              },
              required: ['task', 'dueDate'],
            },
          },
        },
        required: ['summary', 'actionItems'],
      },
      temperature: 0.2,
    });
    const result = safeJsonParse<{
      summary?: string;
      actionItems?: { task: string; dueDate: string }[];
    }>(raw, {});
    if (result?.summary && Array.isArray(result.actionItems)) {
      return { summary: result.summary, actionItems: result.actionItems };
    }
    return null;
  } catch (error) {
    console.error('Error generating summary from notes:', error);
    throw error;
  }
};

export const analyzeRemarkSentiment = async (
  remarkText: string,
): Promise<{ sentiment: 'Positive' | 'Neutral' | 'Negative' | 'Mixed' } | null> => {
  try {
    const prompt = `
Classify the sentiment of this CRM remark as exactly one of: "Positive", "Neutral", "Negative", or "Mixed". Return JSON {"sentiment": "..."}.

**Remark:**
"${remarkText.slice(0, 1200)}"
`;
    const raw = await invokeAiProxy({
      tier: 'fast',
      prompt,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          sentiment: {
            type: 'STRING',
            enum: ['Positive', 'Neutral', 'Negative', 'Mixed'],
          },
        },
        required: ['sentiment'],
      },
      temperature: 0,
    });
    const result = safeJsonParse<{ sentiment?: 'Positive' | 'Neutral' | 'Negative' | 'Mixed' }>(raw, {});
    if (result?.sentiment && ['Positive', 'Neutral', 'Negative', 'Mixed'].includes(result.sentiment)) {
      return { sentiment: result.sentiment };
    }
    return null;
  } catch (error) {
    console.error('Error analyzing remark sentiment:', error);
    return null;
  }
};

export const suggestBestContactTime = async (
  remarks: Remark[],
): Promise<{ suggestion: string; reasoning: string } | null> => {
  if (remarks.length < 3) {
    return {
      suggestion: 'Anytime',
      reasoning: 'Not enough interaction data to provide a specific suggestion.',
    };
  }

  try {
    const interactionHistory = remarks
      .slice(0, 25)
      .map(
        (r) =>
          `- Remark left on ${new Date(r.timestamp).toLocaleString('en-US', {
            weekday: 'long',
            hour: 'numeric',
            minute: 'numeric',
            hour12: true,
          })}`,
      )
      .join('\n');

    const prompt = `
Analyze these CRM interaction timestamps and suggest the best contact window. Today: ${new Date().toLocaleDateString('en-IN')}.
Return JSON {"suggestion": string, "reasoning": string}.

**Interaction History:**
${interactionHistory}
`;
    const raw = await invokeAiProxy({
      tier: 'fast',
      prompt,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          suggestion: { type: 'STRING' },
          reasoning: { type: 'STRING' },
        },
        required: ['suggestion', 'reasoning'],
      },
      temperature: 0.2,
    });
    const result = safeJsonParse<{ suggestion?: string; reasoning?: string }>(raw, {});
    if (result?.suggestion && result?.reasoning) {
      return { suggestion: result.suggestion, reasoning: result.reasoning };
    }
    return null;
  } catch (error) {
    console.error('Error suggesting best contact time:', error);
    return null;
  }
};

export interface AIGoalSuggestion {
  title: string;
  targetAmount: number;
  deadline: string; // ISO string
  milestones: {
    description: string;
    targetDate: string; // ISO string
  }[];
}

export const suggestGoalsAndMilestones = async (
  customer: Customer,
  sales: Sale[],
): Promise<AIGoalSuggestion[]> => {
  try {
    const salesSummary =
      sales.length > 0
        ? `Recent sales: ${sales
            .slice(0, 10)
            .map((s) => `₹${s.amount.toLocaleString('en-IN')} on ${new Date(s.date).toLocaleDateString('en-IN')}`)
            .join(', ')}.`
        : 'No recent sales.';

    const prompt = `
Suggest 1-2 ambitious but achievable quarterly sales goals with 2-3 actionable milestones each. Reference date: ${new Date().toISOString()}.

**Partner Profile:**
- Name: ${customer.firmName || customer.name}
- Tier: ${customer.tier}
- Average 6-Month Sales: ₹${customer.avg6MoSales.toLocaleString('en-IN')}
- Sales This Month: ₹${customer.salesThisMonth.toLocaleString('en-IN')}
- Last Order Recency: ${formatDaysForPrompt(customer.daysSinceLastOrder)}

**Recent Sales History:**
${salesSummary}

Return ONLY a JSON array of {"title", "targetAmount", "deadline", "milestones": [{"description", "targetDate"}]}.
`;
    const raw = await invokeAiProxy({
      tier: 'strategic',
      prompt,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            title: { type: 'STRING' },
            targetAmount: { type: 'NUMBER' },
            deadline: { type: 'STRING' },
            milestones: {
              type: 'ARRAY',
              items: {
                type: 'OBJECT',
                properties: {
                  description: { type: 'STRING' },
                  targetDate: { type: 'STRING' },
                },
                required: ['description', 'targetDate'],
              },
            },
          },
          required: ['title', 'targetAmount', 'deadline', 'milestones'],
        },
      },
      temperature: 0.3,
    });
    const parsed = safeJsonParse<unknown>(raw, []);
    return Array.isArray(parsed) ? (parsed as AIGoalSuggestion[]) : [];
  } catch (error) {
    console.error('Error suggesting goals and milestones:', error);
    throw error;
  }
};

export const generateEmailDraft = async (
  customer: Customer,
  context: string,
  tone: 'Formal' | 'Friendly' | 'Urgent',
  promotedProducts?: string,
  samplesGiven?: string,
): Promise<{ subject: string; body: string } | null> => {
  try {
    const prompt = `
Draft a professional Indian PCD Pharma follow-up email. Refer strictly to Rate and MRP only (never internal costs, margins, or manufacturer names). Return JSON {"subject": string, "body": string} with plain-text body (no markdown) and [Your Name] placeholder.

**Partner Profile:**
- Name: ${customer.firmName || customer.name}
- Location: ${customer.district}, ${customer.state}
- Tier: ${customer.tier}

**Visit Details:**
- Context/Purpose: ${context}
- Promoted Products: ${promotedProducts || 'General Portfolio'}
- Samples/Gifts Left: ${samplesGiven || 'None'}
- Tone: ${tone}
`;
    const raw = await invokeAiProxy({
      tier: 'fast',
      prompt,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          subject: { type: 'STRING' },
          body: { type: 'STRING' },
        },
        required: ['subject', 'body'],
      },
      temperature: 0.35,
    });
    const result = safeJsonParse<{ subject?: string; body?: string }>(raw, {});
    if (result?.subject && result?.body) {
      return { subject: result.subject, body: result.body };
    }
    return null;
  } catch (error) {
    console.error('Error generating email draft:', error);
    return null;
  }
};

export const calculateWinProbability = async (
  customer: Customer,
  sales: Sale[],
  remarks: Remark[],
): Promise<{ score: number; reasoning: string; churnRisk: boolean } | null> => {
  try {
    const salesSummary =
      sales.length > 0
        ? `Recent sales: ${sales
            .slice(0, 5)
            .map((s) => `₹${s.amount} on ${new Date(s.date).toLocaleDateString('en-IN')}`)
            .join(', ')}`
        : 'No recent sales';

    const remarksSummary =
      remarks.length > 0
        ? `Recent remarks: ${remarks
            .slice(0, 3)
            .map((r) => `"${r.remark}" (${r.sentiment})`)
            .join('; ')}`
        : 'No recent remarks';

    const prompt = `
Calculate a Win Probability Score (0-100) and churn risk for this franchise partner. Return JSON {"score": number, "reasoning": string, "churnRisk": boolean}.

**Partner Profile:**
- Name: ${customer.firmName || customer.name}
- Tier: ${customer.tier}
- Sales This Month: ₹${customer.salesThisMonth}
- Avg 6-Mo Sales: ₹${customer.avg6MoSales}
- Last Order Recency: ${formatDaysForPrompt(customer.daysSinceLastOrder)}
- Outstanding Balance: ₹${customer.outstandingBalance}

**Activity:**
${salesSummary}
${remarksSummary}

**Scoring Logic:**
- High (>80): Frequent buyer, low outstanding, positive sentiment, recent activity.
- Low (<40): Inactive (>30 days), never ordered, high outstanding, negative sentiment, or Dead tier.
- churnRisk: true if score < 30 or days since last order > 60 (exclude never-ordered brand-new prospects unless negative sentiment/overdue).
`;
    const raw = await invokeAiProxy({
      tier: 'strategic',
      prompt,
      responseMimeType: 'application/json',
      responseSchema: {
        type: 'OBJECT',
        properties: {
          score: { type: 'NUMBER' },
          reasoning: { type: 'STRING' },
          churnRisk: { type: 'BOOLEAN' },
        },
        required: ['score', 'reasoning', 'churnRisk'],
      },
      temperature: 0.2,
    });
    const result = safeJsonParse<{ score?: number; reasoning?: string; churnRisk?: boolean }>(raw, {});
    if (typeof result?.score === 'number' && typeof result?.reasoning === 'string') {
      return {
        score: Math.min(100, Math.max(0, result.score)),
        reasoning: result.reasoning,
        churnRisk: Boolean(result.churnRisk),
      };
    }
    return null;
  } catch (error) {
    console.error('Error calculating win probability:', error);
    return null;
  }
};

export const chatWithAI = async (
  query: string,
  customers: Customer[],
  sales: Sale[],
  tasks: Task[],
): Promise<string> => {
  try {
    const sanitizedQuery = query.replace(/[`${}<>]/g, '').trim();
    const customerSummary = customers
      .slice(0, 50)
      .map(
        (c) =>
          `${c.firmName || c.name} (${c.tier}): ₹${c.salesThisMonth} sales, ₹${c.outstandingBalance} due, ${formatDaysForPrompt(c.daysSinceLastOrder)}`,
      )
      .join('\n');
    const recentSales = sales
      .slice(0, 20)
      .map((s) => `₹${s.amount} on ${s.date}`)
      .join(', ');
    const pendingTasks = tasks
      .filter((t) => !t.completed)
      .slice(0, 25)
      .map((t) => `${t.task} (Due: ${t.dueDate})`)
      .join('\n');

    const prompt = `
Answer the user's question concisely using only the CRM context below. Refer strictly to Rate and MRP only (never internal costs or manufacturer names).

Customers:
${customerSummary}

Recent Sales:
${recentSales}

Pending Tasks:
${pendingTasks}

User Question: "${sanitizedQuery}"
`;
    const reply = await invokeAiProxy({ tier: 'strategic', prompt, temperature: 0.35, maxOutputTokens: 1024 });
    return reply || "I couldn't generate a response.";
  } catch (error) {
    console.error('Error in chatWithAI:', error);
    return "Sorry, I'm having trouble connecting to the AI right now.";
  }
};
