import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

// One chat per bot (id = bot id); the whole UIMessage[] is stored as JSON.
export const chats = sqliteTable("chats", {
  id: text("id").primaryKey(),
  messages: text("messages").notNull(),
  updatedAt: integer("updated_at").notNull(),
});

// Small key/value store: last model per bot, the approval signing secret.
export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});
