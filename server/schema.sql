
CREATE TABLE IF NOT EXISTS businesses (
 id uuid PRIMARY KEY, slug uuid UNIQUE NOT NULL, name text NOT NULL, address text NOT NULL DEFAULT '', phone text NOT NULL DEFAULT '',
 bw integer NOT NULL DEFAULT 200 CHECK(bw>=0), colour integer NOT NULL DEFAULT 1000 CHECK(colour>=0),
 suspended boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS users (
 id uuid PRIMARY KEY, business_id uuid REFERENCES businesses(id), email text UNIQUE NOT NULL, password_hash text NOT NULL,
 role text NOT NULL CHECK(role IN ('owner','staff','admin')), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS sessions (token_hash text PRIMARY KEY,user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS resets (token_hash text PRIMARY KEY,user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,expires_at timestamptz NOT NULL);
CREATE TABLE IF NOT EXISTS plans (id text PRIMARY KEY, name text NOT NULL, amount integer NOT NULL CHECK(amount>=0), days integer CHECK(days>0), page_limit integer CHECK(page_limit>0), enabled boolean NOT NULL DEFAULT true);
INSERT INTO plans(id,name,amount,days,page_limit) VALUES ('trial','Free trial',0,NULL,10),('monthly','Monthly',9900,30,NULL),('annual','Annual',59900,365,NULL),('lifetime','Lifetime',199900,NULL,NULL) ON CONFLICT DO NOTHING;
CREATE TABLE IF NOT EXISTS subscriptions (id uuid PRIMARY KEY,business_id uuid NOT NULL REFERENCES businesses(id),plan_id text NOT NULL REFERENCES plans(id),expires_at timestamptz,page_limit integer,used_pages integer NOT NULL DEFAULT 0,created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS sub_business ON subscriptions(business_id,created_at DESC);
CREATE TABLE IF NOT EXISTS orders (
 id uuid PRIMARY KEY,business_id uuid NOT NULL REFERENCES businesses(id),subscription_id uuid NOT NULL REFERENCES subscriptions(id),
 tracking_hash text UNIQUE NOT NULL, customer text NOT NULL, contact text NOT NULL DEFAULT '', instructions text NOT NULL DEFAULT '',
 status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Accepted','Printing','Ready for Collection','Completed','Cancelled')),
 pages integer NOT NULL CHECK(pages>0), estimated integer NOT NULL CHECK(estimated>=0), final_amount integer CHECK(final_amount>=0),
 paid integer NOT NULL DEFAULT 0 CHECK(paid>=0), reason text NOT NULL DEFAULT '',created_at timestamptz NOT NULL DEFAULT now(),updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS orders_business ON orders(business_id,created_at DESC);
CREATE TABLE IF NOT EXISTS documents (
 id uuid PRIMARY KEY,order_id uuid NOT NULL REFERENCES orders(id),name text NOT NULL,mime text NOT NULL,storage_key text UNIQUE NOT NULL,
 size integer NOT NULL,page_count integer NOT NULL,settings jsonb NOT NULL,expires_at timestamptz NOT NULL,deleted_at timestamptz
);
CREATE INDEX IF NOT EXISTS documents_expiry ON documents(expires_at) WHERE deleted_at IS NULL;
CREATE TABLE IF NOT EXISTS payments (
 gateway_order text PRIMARY KEY,business_id uuid NOT NULL REFERENCES businesses(id),plan_id text NOT NULL REFERENCES plans(id),amount integer NOT NULL,
 days integer,page_limit integer,gateway_payment text UNIQUE,status text NOT NULL DEFAULT 'created',created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS audit_logs (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,actor uuid REFERENCES users(id),business_id uuid REFERENCES businesses(id),action text NOT NULL,details jsonb NOT NULL DEFAULT '{}',created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS documents_order ON documents(order_id);
