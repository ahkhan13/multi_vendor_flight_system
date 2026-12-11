import { z } from "zod";

const flightSegmentSchema = z.object({
  origin: z.string().regex(/^[A-Z]{3}$/),
  destination: z.string().regex(/^[A-Z]{3}$/),
  departure_at: z.string().datetime({ offset: true })
});

export { flightSegmentSchema };
