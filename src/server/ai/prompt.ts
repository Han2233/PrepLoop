import { createHash } from 'node:crypto';
import { z } from 'zod';

export interface ModelPrompt {
  id: string;
  version: string;
  template: string;
}

/** Hash the instructions sent to the model, independent of the current user's messages. */
export function preparePrompt(prompt: ModelPrompt, formatInstructions = '') {
  const system = (prompt.template + formatInstructions).replace(/\r\n?/g, '\n');
  const hash = createHash('sha256').update(system).digest('hex').slice(0, 8);
  return { system, promptRef: prompt.id + '@' + prompt.version + '#' + hash };
}

export function prepareStructuredPrompt<S extends z.ZodType>(
  prompt: ModelPrompt,
  schema: S,
  example: z.input<S>,
) {
  if (
    !schema.safeParse(example).success ||
    !z.record(z.string(), z.unknown()).safeParse(example).success
  ) {
    throw new Error('Provide a JSON object example that satisfies the output schema.');
  }
  const instructions = [
    'Return exactly one JSON object matching this JSON Schema.',
    JSON.stringify(z.toJSONSchema(schema, { io: 'input' })),
    'Example JSON output:',
    JSON.stringify(example),
  ].join('\n');
  return preparePrompt(prompt, '\n\n' + instructions);
}
