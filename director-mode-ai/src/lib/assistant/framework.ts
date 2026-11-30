import type Anthropic from '@anthropic-ai/sdk';

// Domain-pack framework for the "Ask ClubMode" assistant.
//
// The chat route (src/app/api/assistant/chat/route.ts) is domain-agnostic: it
// handles auth, rate limiting, the Claude tool-use loop, and billing. Everything
// the assistant can actually DO on a given page comes from "domain packs" — one
// per area of the app (JTT, Benchmarks, CourtSheet, …). A pack declares its
// tools, how to resolve its per-request context (and whether it's available at
// all for this user/page), and how to execute each tool.
//
// Destructive tools (things that delete, send, or charge) are gated: they do NOT
// mutate until called a second time with confirm:true. The first call returns a
// preview of exactly what would happen, which the model relays to the user for
// approval. This enforces "preview → confirm" in code rather than trusting the
// model to remember to ask.

export type ToolResult = { ok: boolean } & Record<string, unknown>;

export interface ToolDef<Ctx> {
  schema: Anthropic.Messages.Tool;
  /** Marks a tool that changes/sends/charges. Gated behind confirm:true. */
  destructive?: boolean;
  /**
   * Marks a tool that writes or sends straight away with no preview because it is harmless by
   * design (a test email to the director, a note on the staff board, a match-day check-in).
   * Exams and audits (ASSISTANT_DRY_RUN=1) skip it, so a practice run leaves nothing behind.
   */
  immediate?: boolean;
  /** Perform the action. For destructive tools this runs only after confirm. */
  run: (input: any, ctx: Ctx) => Promise<ToolResult>;
  /**
   * Describe what run() would do WITHOUT mutating. Used for the confirm preview.
   * Should include concrete specifics (names, counts) so the user can approve
   * knowingly. Only consulted for destructive tools; optional otherwise.
   */
  preview?: (input: any, ctx: Ctx) => Promise<ToolResult>;
}

export interface DomainPack<Ctx> {
  /** Stable id, e.g. 'jtt', 'benchmarks'. */
  domain: string;
  /** System guidance appended to the prompt whenever this pack is active. */
  actionsPrompt: string;
  /** Resolve per-request context, or null if this pack is unavailable here. */
  resolve: (userId: string, page: string | undefined) => Promise<Ctx | null>;
  tools: ToolDef<Ctx>[];
}

/** A pack bound to a resolved context: ready-to-send schemas + one executor. */
export interface BoundPack {
  domain: string;
  actionsPrompt: string;
  toolSchemas: Anthropic.Messages.Tool[];
  execute: (name: string, input: any) => Promise<ToolResult>;
}

// Injected into every destructive tool's schema so the model can move from
// preview to commit without the pack author repeating this on each tool.
const CONFIRM_PROP: Record<string, unknown> = {
  confirm: {
    type: 'boolean',
    description:
      'Set true ONLY after the user has explicitly approved this exact action. ' +
      'Omit or set false to preview what would happen without making any change.',
  },
};

/**
 * Bind a pack to a resolved context. Exposes the pack's tool schemas (with a
 * `confirm` flag added to destructive ones) and a single execute() that enforces
 * the preview → confirm protocol.
 */
export function bindPack<Ctx>(pack: DomainPack<Ctx>, ctx: Ctx): BoundPack {
  const byName = new Map(pack.tools.map((t) => [t.schema.name, t]));

  const toolSchemas: Anthropic.Messages.Tool[] = pack.tools.map((t) => {
    if (!t.destructive) return t.schema;
    const existing = (t.schema.input_schema.properties as Record<string, unknown> | null) ?? {};
    return {
      ...t.schema,
      input_schema: {
        ...t.schema.input_schema,
        properties: { ...existing, ...CONFIRM_PROP },
      },
    };
  });

  return {
    domain: pack.domain,
    actionsPrompt: pack.actionsPrompt,
    toolSchemas,
    execute: async (name, input) => {
      const t = byName.get(name);
      if (!t) return { ok: false, error: `Unknown tool ${name}` };
      // ASSISTANT_DRY_RUN=1 (audits/evals): a destructive tool never runs, even with confirm.
      if (t.destructive && (input?.confirm !== true || process.env.ASSISTANT_DRY_RUN === '1')) {
        const preview = t.preview ? await t.preview(input, ctx) : { ok: true as const };
        /*
         * A FAILED preview is not something to confirm.
         *
         * This used to spread the preview and then force `ok: true`, which
         * overwrote a preview's own `ok: false` — so "there is no class with
         * that id" came back to the model as a successful preview awaiting
         * approval. The model would offer it for confirmation, the director
         * would say yes, and the run would then fail for a reason nobody had
         * been shown. Preserve the refusal, and only ask for confirmation of
         * something that can actually happen.
         */
        (globalThis as any).__assistantTrace?.getStore?.()?.push({ tool: name, input, result: preview, preview: true });
        if (preview.ok === false) return preview;
        // A practice run that was told yes: answer as a refusal. Returned as a preview, the model
        // reported the charge as posted (exam, 11/29/26); it does not argue with ok:false.
        if (input?.confirm === true) return { ok: false, dryRun: true, error: 'Practice run: nothing was changed.', wouldHaveDone: preview };
        return { ...preview, ok: true, needsConfirm: true };
      }
      if (t.immediate && process.env.ASSISTANT_DRY_RUN === '1') {
        const skipped = { ok: true as const, dryRun: true, note: 'Practice run: nothing was written or sent.' };
        (globalThis as any).__assistantTrace?.getStore?.()?.push({ tool: name, input, result: skipped, skipped: true });
        return skipped;
      }
      const out = await t.run(input, ctx);
      (globalThis as any).__assistantTrace?.getStore?.()?.push({ tool: name, input, result: out });
      return out;
    },
  };
}
