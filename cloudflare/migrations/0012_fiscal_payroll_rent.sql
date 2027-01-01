-- 0012: Fiscal Year (Shrawan-Ashadh), Payroll, Rent & Utilities (additive only)

CREATE TABLE IF NOT EXISTS taskms_fiscal_years (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  label TEXT NOT NULL,
  bs_start_year INTEGER NOT NULL,
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Open',
  closed_at TEXT,
  closed_by TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (org_id, label)
);
CREATE INDEX IF NOT EXISTS idx_taskms_fy_org ON taskms_fiscal_years(org_id, status);

CREATE TABLE IF NOT EXISTS taskms_salary_profiles (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  basic_salary REAL NOT NULL DEFAULT 0,
  allowance REAL NOT NULL DEFAULT 0,
  tax_percent REAL NOT NULL DEFAULT 0,
  payment_account TEXT,
  updated_at TEXT NOT NULL,
  UNIQUE (org_id, user_id)
);
CREATE INDEX IF NOT EXISTS idx_taskms_salprof_org ON taskms_salary_profiles(org_id);

CREATE TABLE IF NOT EXISTS taskms_payroll_entries (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  fiscal_year_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  month_no INTEGER NOT NULL,
  month_name TEXT NOT NULL,
  working_days INTEGER NOT NULL DEFAULT 0,
  present_days INTEGER NOT NULL DEFAULT 0,
  approved_leave_days INTEGER NOT NULL DEFAULT 0,
  absent_days INTEGER NOT NULL DEFAULT 0,
  basic_salary REAL NOT NULL DEFAULT 0,
  allowance REAL NOT NULL DEFAULT 0,
  absent_deduction REAL NOT NULL DEFAULT 0,
  manual_deduction REAL NOT NULL DEFAULT 0,
  deduction_note TEXT,
  bonus REAL NOT NULL DEFAULT 0,
  bonus_note TEXT,
  tax_amount REAL NOT NULL DEFAULT 0,
  net_payable REAL NOT NULL DEFAULT 0,
  paid_amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Pending',
  payment_method TEXT,
  paid_at TEXT,
  reference_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (fiscal_year_id, user_id, month_no)
);
CREATE INDEX IF NOT EXISTS idx_taskms_pay_fy ON taskms_payroll_entries(org_id, fiscal_year_id, month_no);
CREATE INDEX IF NOT EXISTS idx_taskms_pay_user ON taskms_payroll_entries(org_id, user_id);

CREATE TABLE IF NOT EXISTS taskms_rent_agreements (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  unit_id TEXT,
  property_name TEXT NOT NULL,
  landlord_name TEXT,
  landlord_phone TEXT,
  monthly_rent REAL NOT NULL DEFAULT 0,
  deposit_amount REAL NOT NULL DEFAULT 0,
  tds_percent REAL NOT NULL DEFAULT 10,
  annual_increment_pct REAL NOT NULL DEFAULT 0,
  due_day INTEGER NOT NULL DEFAULT 5,
  status TEXT NOT NULL DEFAULT 'Active',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_taskms_rent_agr_org ON taskms_rent_agreements(org_id, status);

CREATE TABLE IF NOT EXISTS taskms_rent_entries (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL,
  fiscal_year_id TEXT NOT NULL,
  agreement_id TEXT NOT NULL,
  month_no INTEGER NOT NULL,
  month_name TEXT NOT NULL,
  rent_amount REAL NOT NULL DEFAULT 0,
  tds_amount REAL NOT NULL DEFAULT 0,
  electricity_amount REAL NOT NULL DEFAULT 0,
  water_amount REAL NOT NULL DEFAULT 0,
  internet_amount REAL NOT NULL DEFAULT 0,
  other_amount REAL NOT NULL DEFAULT 0,
  other_note TEXT,
  total_payable REAL NOT NULL DEFAULT 0,
  paid_amount REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Pending',
  payment_method TEXT,
  paid_at TEXT,
  reference_note TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (fiscal_year_id, agreement_id, month_no)
);
CREATE INDEX IF NOT EXISTS idx_taskms_rent_ent_fy ON taskms_rent_entries(org_id, fiscal_year_id, month_no);
