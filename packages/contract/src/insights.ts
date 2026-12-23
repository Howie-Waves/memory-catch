import { z } from 'zod';
import { ItemSummary } from './items';

// ---- what was read, per day ---------------------------------------------------------------

export const ActivityDay = z.object({
  /** The user's local day, YYYY-MM-DD. */
  day: z.string(),
  /** Pages remembered while reading. */
  read: z.number().int(),
  /** Pages saved on purpose. */
  saved: z.number().int(),
});
export type ActivityDay = z.infer<typeof ActivityDay>;

export const ActivityQuery = z.object({ days: z.coerce.number().int().min(1).max(366).default(30) });
/** Oldest first; days without pages are included as zeros. */
export const ActivityResponse = z.object({ days: z.array(ActivityDay) });
export type ActivityResponse = z.infer<typeof ActivityResponse>;

// ---- related pages ------------------------------------------------------------------------

export const RelatedItem = z.object({
  item: ItemSummary,
  /** 0..1, how close the two pages are in meaning. */
  score: z.number(),
});
export type RelatedItem = z.infer<typeof RelatedItem>;

export const RelatedQuery = z.object({ limit: z.coerce.number().int().min(1).max(20).default(6) });
export const RelatedResponse = z.object({ related: z.array(RelatedItem) });
export type RelatedResponse = z.infer<typeof RelatedResponse>;

/** "What do I know about the page I am looking at?" — for a page open in the browser. */
export const PageContextRequest = z.object({
  url: z.string().min(1).max(8192),
  title: z.string().max(1000).default(''),
  limit: z.number().int().min(1).max(20).default(6),
});
export type PageContextRequest = z.infer<typeof PageContextRequest>;
export type PageContextRequestInput = z.input<typeof PageContextRequest>;

export const PageContextResponse = z.object({
  /** The saved copy of this page, when there is one. */
  item: ItemSummary.nullable(),
  related: z.array(RelatedItem),
  /** Never recorded automatically (an excluded site, a local address, a search page). */
  excluded: z.boolean(),
});
export type PageContextResponse = z.infer<typeof PageContextResponse>;

// ---- things worth coming back to ------------------------------------------------------------

export const ResurfacedItem = z.object({
  item: ItemSummary,
  /** The recently read page it belongs with, or null when it was simply saved long ago and never reopened. */
  because: z.object({ id: z.number().int(), title: z.string() }).nullable(),
});
export type ResurfacedItem = z.infer<typeof ResurfacedItem>;

export const ResurfaceQuery = z.object({ limit: z.coerce.number().int().min(1).max(12).default(4) });
export const ResurfaceResponse = z.object({ items: z.array(ResurfacedItem) });
export type ResurfaceResponse = z.infer<typeof ResurfaceResponse>;

// ---- topics ---------------------------------------------------------------------------------

/** A group of pages about the same thing, found automatically. */
export const Topic = z.object({
  id: z.number().int(),
  name: z.string(),
  nameSource: z.enum(['auto', 'user']),
  keywords: z.array(z.string()),
  itemCount: z.number().int(),
  firstAt: z.string(),
  lastAt: z.string(),
  /** Pages per week, oldest first, for the last 12 weeks. */
  weekly: z.array(z.number().int()),
  /** A few of its pages, the most typical first. */
  preview: z.array(ItemSummary),
});
export type Topic = z.infer<typeof Topic>;

export const TopicsResponse = z.object({
  topics: z.array(Topic),
  /** Pages that belong to no topic (yet). */
  unsorted: z.number().int(),
  /** False while there is too little to group, or semantic search is off. */
  available: z.boolean(),
  updatedAt: z.string().nullable(),
});
export type TopicsResponse = z.infer<typeof TopicsResponse>;

export const TopicDetail = Topic.omit({ preview: true }).extend({ items: z.array(ItemSummary) });
export type TopicDetail = z.infer<typeof TopicDetail>;

export const PatchTopicRequest = z.object({ name: z.string().trim().min(1).max(60) });
export type PatchTopicRequest = z.infer<typeof PatchTopicRequest>;
