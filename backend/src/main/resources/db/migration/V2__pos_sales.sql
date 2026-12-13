CREATE TABLE pos_connections (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    provider text NOT NULL CHECK (btrim(provider) <> ''),
    external_merchant_id text NOT NULL CHECK (btrim(external_merchant_id) <> ''),
    enabled boolean NOT NULL DEFAULT true,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (provider, external_merchant_id)
);

CREATE TABLE cafe_tables (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    label text NOT NULL CHECK (btrim(label) <> ''),
    archived_at timestamptz
);

CREATE UNIQUE INDEX cafe_tables_active_label_idx ON cafe_tables(label) WHERE archived_at IS NULL;

CREATE TABLE pos_table_mappings (
    connection_id bigint NOT NULL REFERENCES pos_connections(id),
    external_table_id text NOT NULL CHECK (btrim(external_table_id) <> ''),
    cafe_table_id bigint NOT NULL REFERENCES cafe_tables(id),
    PRIMARY KEY (connection_id, external_table_id)
);

CREATE TABLE pos_orders (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    connection_id bigint NOT NULL REFERENCES pos_connections(id),
    external_order_id text NOT NULL CHECK (btrim(external_order_id) <> ''),
    external_table_id text,
    cafe_table_id bigint REFERENCES cafe_tables(id),
    table_label_snapshot text,
    opened_at timestamptz,
    source_updated_at timestamptz,
    imported_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (connection_id, external_order_id),
    CHECK ((cafe_table_id IS NULL) = (table_label_snapshot IS NULL))
);

CREATE INDEX pos_orders_table_idx ON pos_orders(cafe_table_id);
CREATE INDEX pos_orders_unmapped_idx ON pos_orders(connection_id, external_table_id) WHERE cafe_table_id IS NULL;

CREATE TABLE pos_payments (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    order_id bigint NOT NULL REFERENCES pos_orders(id),
    external_payment_id text NOT NULL CHECK (btrim(external_payment_id) <> ''),
    amount_won bigint NOT NULL CHECK (amount_won > 0),
    paid_at timestamptz NOT NULL,
    business_date date NOT NULL,
    UNIQUE (order_id, external_payment_id)
);

CREATE INDEX pos_payments_business_date_idx ON pos_payments(business_date, paid_at);

CREATE TABLE pos_refunds (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    payment_id bigint NOT NULL REFERENCES pos_payments(id),
    external_refund_id text NOT NULL CHECK (btrim(external_refund_id) <> ''),
    amount_won bigint NOT NULL CHECK (amount_won > 0),
    refunded_at timestamptz NOT NULL,
    business_date date NOT NULL,
    UNIQUE (payment_id, external_refund_id)
);

CREATE INDEX pos_refunds_business_date_idx ON pos_refunds(business_date, refunded_at);

CREATE TABLE pos_sync_checkpoints (
    connection_id bigint NOT NULL REFERENCES pos_connections(id),
    stream text NOT NULL CHECK (btrim(stream) <> ''),
    cursor_value text,
    last_success_at timestamptz,
    PRIMARY KEY (connection_id, stream)
);
