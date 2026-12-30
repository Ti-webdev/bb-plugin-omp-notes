import { defineRpcContract } from '@get-bb/plugin-sdk';
import { z } from 'zod';

export const note = z.object({
  advisor: z.string(), time: z.number(), text: z.string(), severity: z.string(),
  provider: z.string().optional(), model: z.string().optional(),
});
export type Note = z.infer<typeof note>;
export const hostContract = defineRpcContract({
  notes: { input: z.uuid(), output: z.array(note) },
  summarize: {
    input: z.strictObject({
      location: z.string().min(1), advisor: z.string().min(1).max(256), model: z.string().min(1).max(1024),
      notes: z.array(z.string().max(16000)).min(1).max(128),
    }),
    output: z.string().min(1).max(180),
  },
});
