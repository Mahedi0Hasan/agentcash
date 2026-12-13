DROP TABLE entries;
--> statement-breakpoint
DROP TABLE entry_details;
--> statement-breakpoint
CREATE TABLE day_sheets (
  date TEXT PRIMARY KEY,
  opening_paisa INTEGER NOT NULL DEFAULT 0,
  counted_cash_paisa INTEGER,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE transactions (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  type TEXT NOT NULL,
  amount_paisa INTEGER NOT NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE opening_closing (
  date TEXT PRIMARY KEY,
  opening_paisa INTEGER,
  agent_give_paisa INTEGER,
  agent_took_paisa INTEGER,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE grand_balance (
  date TEXT PRIMARY KEY,
  input_grand_paisa INTEGER,
  locked INTEGER NOT NULL DEFAULT 0,
  mother_paisa INTEGER,
  cash_register_paisa INTEGER,
  office_commission_paisa INTEGER,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE cash_register (
  date TEXT PRIMARY KEY,
  input_paisa INTEGER,
  updated_at INTEGER NOT NULL
);
--> statement-breakpoint
CREATE TABLE cash_register_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  amount_paisa INTEGER NOT NULL DEFAULT 0,
  sort INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE note_counts (
  date TEXT NOT NULL,
  denomination INTEGER NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (date, denomination)
);
