import { z } from 'zod';

export const GeocodeQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
});

export const GeocodeAddressSchema = z.object({
  house_number: z.string().optional(),
  road: z.string().optional(),
  neighbourhood: z.string().optional(),
  suburb: z.string().optional(),
  city: z.string().optional(),
  town: z.string().optional(),
  village: z.string().optional(),
  municipality: z.string().optional(),
  state: z.string().optional(),
  postcode: z.string().optional(),
  country: z.string().optional(),
  country_code: z.string().optional(),
});

export const GeocodeResultSchema = z.object({
  display_name: z.string(),
  lat: z.string(),
  lon: z.string(),
  type: z.string().optional(),
  importance: z.number().optional(),
  address: GeocodeAddressSchema.optional(),
});

export const ReverseGeocodeQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});

export const GeocodeResponseSchema = z.array(GeocodeResultSchema);

export type GeocodeQuery = z.infer<typeof GeocodeQuerySchema>;
export type GeocodeResult = z.infer<typeof GeocodeResultSchema>;
export type GeocodeResponse = z.infer<typeof GeocodeResponseSchema>;
export type ReverseGeocodeQuery = z.infer<typeof ReverseGeocodeQuerySchema>;
