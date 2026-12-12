-- ============================================================================
-- CALL MODE BACKEND CONNECTIONS MIGRATION (4 CAPABILITIES)
-- 1. Client Location Geocoding & Fallback Rule (columns + lookup + trigger)
-- 2. Live Weather & Regional News Response Cache (3-hour Postgres cache)
-- 3. Invoice Line-Item Aggregation Views (90d Client Top/Declining vs Company Top)
-- 4. Parameterized Time-Series Sales Query (monthly/yearly + YoY + custom dates)
-- Safe to run multiple times (idempotent).
-- ============================================================================

BEGIN;

-- ============================================================================
-- 1. CLIENT LOCATION GEOCODING & FALLBACK SCHEMA
-- ============================================================================

ALTER TABLE public.customers
    ADD COLUMN IF NOT EXISTS city TEXT,
    ADD COLUMN IF NOT EXISTS district TEXT,
    ADD COLUMN IF NOT EXISTS state TEXT,
    ADD COLUMN IF NOT EXISTS pincode TEXT,
    ADD COLUMN IF NOT EXISTS monopoly_status TEXT DEFAULT 'Non-Monopoly',
    ADD COLUMN IF NOT EXISTS gstin TEXT,
    ADD COLUMN IF NOT EXISTS dl_expiry_date DATE,
    ADD COLUMN IF NOT EXISTS latitude NUMERIC(9,6),
    ADD COLUMN IF NOT EXISTS longitude NUMERIC(9,6),
    ADD COLUMN IF NOT EXISTS geocoded_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS public.indian_location_coords (
    id SERIAL PRIMARY KEY,
    location_name TEXT NOT NULL,
    state_name TEXT NOT NULL,
    location_type TEXT NOT NULL DEFAULT 'city' CHECK (location_type IN ('city', 'district', 'state')),
    pincode_prefix TEXT,
    latitude NUMERIC(9,6) NOT NULL,
    longitude NUMERIC(9,6) NOT NULL,
    UNIQUE (location_name, state_name, location_type)
);

ALTER TABLE public.indian_location_coords ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "indian_location_coords_select" ON public.indian_location_coords;
CREATE POLICY "indian_location_coords_select" ON public.indian_location_coords
    FOR SELECT USING (auth.uid() IS NOT NULL);

INSERT INTO public.indian_location_coords (location_name, state_name, location_type, pincode_prefix, latitude, longitude)
VALUES
    -- Major Commercial / PCD Pharma Cities & Districts
    ('Mumbai', 'Maharashtra', 'city', '400', 19.076000, 72.877700),
    ('Andheri East', 'Maharashtra', 'city', '400069', 19.113600, 72.869700),
    ('Pune', 'Maharashtra', 'city', '411', 18.520400, 73.856700),
    ('Nagpur', 'Maharashtra', 'city', '440', 21.145800, 79.088200),
    ('Nashik', 'Maharashtra', 'city', '422', 19.997500, 73.789800),
    ('Aurangabad', 'Maharashtra', 'city', '431', 19.876200, 75.343300),
    ('Thane', 'Maharashtra', 'district', '4006', 19.218300, 72.978100),
    ('Ahmedabad', 'Gujarat', 'city', '380', 23.022500, 72.571400),
    ('Surat', 'Gujarat', 'city', '395', 21.170200, 72.831100),
    ('Vadodara', 'Gujarat', 'city', '390', 22.307200, 73.181200),
    ('Rajkot', 'Gujarat', 'city', '360', 22.303900, 70.802200),
    ('Bengaluru', 'Karnataka', 'city', '560', 12.971600, 77.594600),
    ('Bengaluru Urban', 'Karnataka', 'district', '560', 12.971600, 77.594600),
    ('Mysuru', 'Karnataka', 'city', '570', 12.295800, 76.639400),
    ('Hubballi', 'Karnataka', 'city', '580', 15.364700, 75.124000),
    ('Lucknow', 'Uttar Pradesh', 'city', '226', 26.846700, 80.946200),
    ('Kanpur', 'Uttar Pradesh', 'city', '208', 26.449900, 80.331900),
    ('Varanasi', 'Uttar Pradesh', 'city', '221', 25.317600, 82.973900),
    ('Agra', 'Uttar Pradesh', 'city', '282', 27.176700, 78.008100),
    ('Noida', 'Uttar Pradesh', 'city', '201', 28.535500, 77.391000),
    ('Ghaziabad', 'Uttar Pradesh', 'city', '2010', 28.669200, 77.453800),
    ('Prayagraj', 'Uttar Pradesh', 'city', '211', 25.435800, 81.846300),
    ('Jaipur', 'Rajasthan', 'city', '302', 26.912400, 75.787300),
    ('Jodhpur', 'Rajasthan', 'city', '342', 26.238900, 73.024300),
    ('Udaipur', 'Rajasthan', 'city', '313', 24.585400, 73.712500),
    ('Kota', 'Rajasthan', 'city', '324', 25.213800, 75.864800),
    ('Indore', 'Madhya Pradesh', 'city', '452', 22.719600, 75.857700),
    ('Bhopal', 'Madhya Pradesh', 'city', '462', 23.259900, 77.412600),
    ('Jabalpur', 'Madhya Pradesh', 'city', '482', 23.181500, 79.986400),
    ('Gwalior', 'Madhya Pradesh', 'city', '474', 26.218300, 78.182800),
    ('New Delhi', 'Delhi', 'city', '110', 28.613900, 77.209000),
    ('Central Delhi', 'Delhi', 'district', '110', 28.644800, 77.216700),
    ('Chennai', 'Tamil Nadu', 'city', '600', 13.082700, 80.270700),
    ('Coimbatore', 'Tamil Nadu', 'city', '641', 11.016800, 76.955800),
    ('Madurai', 'Tamil Nadu', 'city', '625', 9.925200, 78.119800),
    ('Hyderabad', 'Telangana', 'city', '500', 17.385000, 78.486700),
    ('Warangal', 'Telangana', 'city', '506', 17.968900, 79.594100),
    ('Vijayawada', 'Andhra Pradesh', 'city', '520', 16.506200, 80.648000),
    ('Visakhapatnam', 'Andhra Pradesh', 'city', '530', 17.686800, 83.218500),
    ('Kolkata', 'West Bengal', 'city', '700', 22.572600, 88.363900),
    ('Siliguri', 'West Bengal', 'city', '734', 26.727100, 88.395300),
    ('Patna', 'Bihar', 'city', '800', 25.594100, 85.137600),
    ('Muzaffarpur', 'Bihar', 'city', '842', 26.119700, 85.391000),
    ('Gaya', 'Bihar', 'city', '823', 24.791400, 85.000200),
    ('Ranchi', 'Jharkhand', 'city', '834', 23.344100, 85.309600),
    ('Jamshedpur', 'Jharkhand', 'city', '831', 22.804600, 86.202900),
    ('Bhubaneswar', 'Odisha', 'city', '751', 20.296100, 85.824500),
    ('Cuttack', 'Odisha', 'city', '753', 20.462500, 85.883000),
    ('Chandigarh', 'Chandigarh', 'city', '160', 30.733300, 76.779400),
    ('Ludhiana', 'Punjab', 'city', '141', 30.901000, 75.857300),
    ('Amritsar', 'Punjab', 'city', '143', 31.634000, 74.872300),
    ('Jalandhar', 'Punjab', 'city', '144', 31.326000, 75.576200),
    ('Gurugram', 'Haryana', 'city', '122', 28.459500, 77.026600),
    ('Faridabad', 'Haryana', 'city', '121', 28.408900, 77.317800),
    ('Ambala', 'Haryana', 'city', '134', 30.375200, 76.782100),
    ('Dehradun', 'Uttarakhand', 'city', '248', 30.316500, 78.032200),
    ('Haridwar', 'Uttarakhand', 'city', '249', 29.945700, 78.164200),
    ('Shimla', 'Himachal Pradesh', 'city', '171', 31.104800, 77.173400),
    ('Kochi', 'Kerala', 'city', '682', 9.931200, 76.267300),
    ('Ernakulam', 'Kerala', 'district', '682', 9.981600, 76.299900),
    ('Kozhikode', 'Kerala', 'city', '673', 11.258800, 75.780400),
    ('Thiruvananthapuram', 'Kerala', 'city', '695', 8.524100, 76.936600),
    ('Guwahati', 'Assam', 'city', '781', 26.144500, 91.736200),
    ('Raipur', 'Chhattisgarh', 'city', '492', 21.251400, 81.629600),
    ('Jammu', 'Jammu and Kashmir', 'city', '180', 32.726600, 74.857000),
    ('Srinagar', 'Jammu and Kashmir', 'city', '190', 34.083700, 74.797300),
    ('Panaji', 'Goa', 'city', '403', 15.490900, 73.827800),
    -- State / UT Fallback Centroids
    ('Maharashtra', 'Maharashtra', 'state', '4', 19.751500, 75.713900),
    ('Gujarat', 'Gujarat', 'state', '3', 22.258700, 71.192400),
    ('Karnataka', 'Karnataka', 'state', '56', 15.317300, 75.713900),
    ('Uttar Pradesh', 'Uttar Pradesh', 'state', '2', 26.846700, 80.946200),
    ('Rajasthan', 'Rajasthan', 'state', '30', 27.023800, 74.217900),
    ('Madhya Pradesh', 'Madhya Pradesh', 'state', '45', 22.973400, 78.656900),
    ('Delhi', 'Delhi', 'state', '11', 28.704100, 77.102500),
    ('Tamil Nadu', 'Tamil Nadu', 'state', '6', 11.127100, 78.656900),
    ('Telangana', 'Telangana', 'state', '50', 18.112400, 79.019300),
    ('Andhra Pradesh', 'Andhra Pradesh', 'state', '5', 15.912900, 79.740000),
    ('West Bengal', 'West Bengal', 'state', '7', 22.986800, 87.855000),
    ('Bihar', 'Bihar', 'state', '8', 25.096100, 85.313100),
    ('Jharkhand', 'Jharkhand', 'state', '83', 23.610200, 85.279900),
    ('Odisha', 'Odisha', 'state', '75', 20.951700, 85.098500),
    ('Punjab', 'Punjab', 'state', '14', 31.147100, 75.341200),
    ('Haryana', 'Haryana', 'state', '12', 29.058800, 76.085600),
    ('Uttarakhand', 'Uttarakhand', 'state', '24', 30.066800, 79.019300),
    ('Himachal Pradesh', 'Himachal Pradesh', 'state', '17', 31.104800, 77.173400),
    ('Kerala', 'Kerala', 'state', '68', 10.850500, 76.271100),
    ('Assam', 'Assam', 'state', '78', 26.200600, 92.937600),
    ('Chhattisgarh', 'Chhattisgarh', 'state', '49', 21.278700, 81.866100),
    ('Jammu and Kashmir', 'Jammu and Kashmir', 'state', '18', 33.778200, 76.576200),
    ('Goa', 'Goa', 'state', '403', 15.299300, 74.124000),
    ('Chandigarh', 'Chandigarh', 'state', '16', 30.733300, 76.779400)
ON CONFLICT (location_name, state_name, location_type) DO UPDATE
SET
    pincode_prefix = EXCLUDED.pincode_prefix,
    latitude = EXCLUDED.latitude,
    longitude = EXCLUDED.longitude;

CREATE OR REPLACE FUNCTION public.geocode_customer_location()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_lat NUMERIC(9,6);
    v_lon NUMERIC(9,6);
    v_location_changed BOOLEAN := FALSE;
BEGIN
    -- Normalize Monopoly status (fixes Unknown / NULL)
    IF NEW.monopoly_status IS NULL OR TRIM(NEW.monopoly_status) = '' OR LOWER(TRIM(NEW.monopoly_status)) = 'unknown' THEN
        NEW.monopoly_status := 'Non-Monopoly';
    ELSIF LOWER(TRIM(NEW.monopoly_status)) = 'monopoly' THEN
        NEW.monopoly_status := 'Monopoly';
    ELSE
        NEW.monopoly_status := 'Non-Monopoly';
    END IF;

    IF TG_OP = 'INSERT' THEN
        v_location_changed := TRUE;
    ELSE
        v_location_changed :=
            COALESCE(NEW.city, '') IS DISTINCT FROM COALESCE(OLD.city, '') OR
            COALESCE(NEW.district, '') IS DISTINCT FROM COALESCE(OLD.district, '') OR
            COALESCE(NEW.state, '') IS DISTINCT FROM COALESCE(OLD.state, '') OR
            COALESCE(NEW.pincode, '') IS DISTINCT FROM COALESCE(OLD.pincode, '');
    END IF;

    -- Backfill city from district when blank
    IF (NEW.city IS NULL OR TRIM(NEW.city) = '') AND NEW.district IS NOT NULL AND LOWER(TRIM(NEW.district)) <> 'unknown' THEN
        NEW.city := TRIM(NEW.district);
    END IF;

    IF NEW.latitude IS NULL OR NEW.longitude IS NULL OR v_location_changed THEN
        -- 1. Try city match
        IF NEW.city IS NOT NULL AND TRIM(NEW.city) <> '' THEN
            SELECT latitude, longitude INTO v_lat, v_lon
            FROM public.indian_location_coords
            WHERE LOWER(location_name) = LOWER(TRIM(NEW.city))
               OR LOWER(TRIM(NEW.city)) LIKE LOWER(location_name) || '%'
            ORDER BY CASE WHEN LOWER(location_name) = LOWER(TRIM(NEW.city)) THEN 0 ELSE 1 END
            LIMIT 1;
        END IF;

        -- 2. Try district match
        IF v_lat IS NULL AND NEW.district IS NOT NULL AND TRIM(NEW.district) <> '' THEN
            SELECT latitude, longitude INTO v_lat, v_lon
            FROM public.indian_location_coords
            WHERE LOWER(location_name) = LOWER(TRIM(NEW.district))
               OR LOWER(TRIM(NEW.district)) LIKE LOWER(location_name) || '%'
            ORDER BY CASE WHEN LOWER(location_name) = LOWER(TRIM(NEW.district)) THEN 0 ELSE 1 END
            LIMIT 1;
        END IF;

        -- 3. Try pincode prefix match
        IF v_lat IS NULL AND NEW.pincode IS NOT NULL AND LENGTH(TRIM(NEW.pincode)) >= 3 THEN
            SELECT latitude, longitude INTO v_lat, v_lon
            FROM public.indian_location_coords
            WHERE pincode_prefix IS NOT NULL
              AND TRIM(NEW.pincode) LIKE pincode_prefix || '%'
            ORDER BY LENGTH(pincode_prefix) DESC
            LIMIT 1;
        END IF;

        -- 4. Try state centroid match
        IF v_lat IS NULL AND NEW.state IS NOT NULL AND TRIM(NEW.state) <> '' THEN
            SELECT latitude, longitude INTO v_lat, v_lon
            FROM public.indian_location_coords
            WHERE LOWER(state_name) = LOWER(TRIM(NEW.state))
            ORDER BY CASE WHEN location_type = 'state' THEN 0 ELSE 1 END
            LIMIT 1;
        END IF;

        -- 5. Fallback India centroid
        IF v_lat IS NULL THEN
            v_lat := 22.973400;
            v_lon := 78.656900;
        END IF;

        NEW.latitude := v_lat;
        NEW.longitude := v_lon;
        NEW.geocoded_at := NOW();
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_geocode_customer_location ON public.customers;
CREATE TRIGGER trg_geocode_customer_location
    BEFORE INSERT OR UPDATE ON public.customers
    FOR EACH ROW
    EXECUTE FUNCTION public.geocode_customer_location();

-- Backfill existing customers through the trigger
UPDATE public.customers
SET monopoly_status = COALESCE(NULLIF(NULLIF(TRIM(monopoly_status), ''), 'Unknown'), 'Non-Monopoly')
WHERE latitude IS NULL OR longitude IS NULL OR monopoly_status IS NULL OR LOWER(monopoly_status) = 'unknown';


-- ============================================================================
-- 2. LIVE WEATHER & REGIONAL NEWS CACHE TABLE (3-HOUR TTL)
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.location_pulse_cache (
    cache_key TEXT PRIMARY KEY,
    city TEXT,
    district TEXT,
    state TEXT,
    pincode TEXT,
    latitude NUMERIC(9,6),
    longitude NUMERIC(9,6),
    weather_json JSONB,
    news_json JSONB,
    seasonal_tip TEXT,
    is_live_news BOOLEAN NOT NULL DEFAULT FALSE,
    cached_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '3 hours')
);

CREATE INDEX IF NOT EXISTS idx_location_pulse_expires ON public.location_pulse_cache (expires_at);

ALTER TABLE public.location_pulse_cache ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "location_pulse_cache_select" ON public.location_pulse_cache;
CREATE POLICY "location_pulse_cache_select" ON public.location_pulse_cache
    FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS "location_pulse_cache_write" ON public.location_pulse_cache;
CREATE POLICY "location_pulse_cache_write" ON public.location_pulse_cache
    FOR ALL USING (auth.uid() IS NOT NULL) WITH CHECK (auth.uid() IS NOT NULL);


-- ============================================================================
-- 3. INVOICE LINE-ITEM AGGREGATION FOR 3-WAY PRODUCT INTELLIGENCE
-- ============================================================================

ALTER TABLE public.invoice_items
    ADD COLUMN IF NOT EXISTS product_id UUID REFERENCES public.products(id) ON DELETE SET NULL;

CREATE OR REPLACE FUNCTION public.sync_invoice_item_product_id()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF NEW.product_id IS NULL AND NEW.product_name IS NOT NULL THEN
        SELECT id INTO NEW.product_id
        FROM public.products
        WHERE LOWER(TRIM(brand_name)) = LOWER(TRIM(NEW.product_name))
        LIMIT 1;
    END IF;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_sync_invoice_item_product_id ON public.invoice_items;
CREATE TRIGGER trg_sync_invoice_item_product_id
    BEFORE INSERT OR UPDATE ON public.invoice_items
    FOR EACH ROW
    EXECUTE FUNCTION public.sync_invoice_item_product_id();

-- Backfill product_id for existing invoice_items
UPDATE public.invoice_items ii
SET product_id = p.id
FROM public.products p
WHERE ii.product_id IS NULL
  AND LOWER(TRIM(ii.product_name)) = LOWER(TRIM(p.brand_name));

CREATE OR REPLACE VIEW public.client_product_intelligence
WITH (security_invoker = true)
AS
WITH base AS (
    SELECT
        i.customer_id,
        COALESCE(ii.product_id, p.id) AS resolved_product_id,
        LOWER(TRIM(COALESCE(p.brand_name, ii.product_name))) AS product_key,
        COALESCE(p.brand_name, ii.product_name) AS brand_name,
        COALESCE(p.packing, ii.pack, '10x10') AS packing,
        p.segment,
        COALESCE(p.purchase_rate, ii.rate, 0) AS ptr_rate,
        COALESCE(ii.quantity, 0) AS quantity,
        COALESCE(ii.amount, COALESCE(ii.quantity, 0) * COALESCE(ii.rate, 0)) AS amount,
        i.date AS invoice_date
    FROM public.invoice_items ii
    JOIN public.invoices i ON i.id = ii.invoice_id
    LEFT JOIN public.products p
        ON p.id = ii.product_id OR LOWER(TRIM(p.brand_name)) = LOWER(TRIM(ii.product_name))
)
SELECT
    customer_id,
    MAX(resolved_product_id::TEXT)::UUID AS product_id,
    product_key,
    MAX(brand_name) AS brand_name,
    MAX(packing) AS packing,
    MAX(segment) AS segment,
    ROUND(MAX(ptr_rate), 2) AS ptr_rate,
    CASE
        WHEN MAX(segment) IN ('Antibiotics', 'Gastroenterology') THEN '10+1'
        WHEN MAX(segment) IN ('Cardiology', 'Diabetology') THEN '10+1 Slab'
        ELSE 'Std PTR'
    END AS scheme_label,
    SUM(CASE WHEN invoice_date >= (CURRENT_DATE - 90) THEN quantity ELSE 0 END) AS units_90d,
    SUM(CASE WHEN invoice_date >= (CURRENT_DATE - 90) THEN amount ELSE 0 END) AS revenue_90d,
    SUM(CASE WHEN invoice_date < (CURRENT_DATE - 90) AND invoice_date >= (CURRENT_DATE - 180) THEN quantity ELSE 0 END) AS units_prior_90d,
    SUM(CASE WHEN invoice_date < (CURRENT_DATE - 90) AND invoice_date >= (CURRENT_DATE - 180) THEN amount ELSE 0 END) AS revenue_prior_90d,
    SUM(quantity) AS total_units,
    SUM(amount) AS total_revenue,
    MAX(invoice_date) AS last_order_date,
    GREATEST(0, (CURRENT_DATE - MAX(invoice_date)))::INTEGER AS days_since_last_order,
    CASE
        WHEN SUM(CASE WHEN invoice_date < (CURRENT_DATE - 90) AND invoice_date >= (CURRENT_DATE - 180) THEN amount ELSE 0 END) > 0
        THEN ROUND(
            (
                (SUM(CASE WHEN invoice_date >= (CURRENT_DATE - 90) THEN amount ELSE 0 END)
                 - SUM(CASE WHEN invoice_date < (CURRENT_DATE - 90) AND invoice_date >= (CURRENT_DATE - 180) THEN amount ELSE 0 END))
                / SUM(CASE WHEN invoice_date < (CURRENT_DATE - 90) AND invoice_date >= (CURRENT_DATE - 180) THEN amount ELSE 0 END)
            ) * 100,
            1
        )
        ELSE 0
    END AS delta_pct,
    (
        (
            SUM(CASE WHEN invoice_date < (CURRENT_DATE - 90) AND invoice_date >= (CURRENT_DATE - 180) THEN amount ELSE 0 END) > 0
            AND (
                (SUM(CASE WHEN invoice_date >= (CURRENT_DATE - 90) THEN amount ELSE 0 END)
                 - SUM(CASE WHEN invoice_date < (CURRENT_DATE - 90) AND invoice_date >= (CURRENT_DATE - 180) THEN amount ELSE 0 END))
                / SUM(CASE WHEN invoice_date < (CURRENT_DATE - 90) AND invoice_date >= (CURRENT_DATE - 180) THEN amount ELSE 0 END)
            ) * 100 <= -30
        )
        OR GREATEST(0, (CURRENT_DATE - MAX(invoice_date))) > 35
    ) AS is_declining
FROM base
GROUP BY customer_id, product_key;

CREATE OR REPLACE VIEW public.company_top_skus
WITH (security_invoker = true)
AS
WITH inv_agg AS (
    SELECT
        COALESCE(ii.product_id, p.id) AS resolved_product_id,
        LOWER(TRIM(COALESCE(p.brand_name, ii.product_name))) AS product_key,
        MAX(COALESCE(p.brand_name, ii.product_name)) AS brand_name,
        MAX(COALESCE(p.packing, ii.pack, '10x10')) AS packing,
        MAX(p.segment) AS segment,
        ROUND(MAX(COALESCE(p.purchase_rate, ii.rate, 0)), 2) AS ptr_rate,
        SUM(CASE WHEN i.date >= (CURRENT_DATE - 90) THEN COALESCE(ii.quantity, 0) ELSE 0 END) AS units_90d,
        SUM(CASE WHEN i.date >= (CURRENT_DATE - 90) THEN COALESCE(ii.amount, COALESCE(ii.quantity, 0) * COALESCE(ii.rate, 0)) ELSE 0 END) AS revenue_90d,
        SUM(COALESCE(ii.quantity, 0)) AS total_units,
        SUM(COALESCE(ii.amount, COALESCE(ii.quantity, 0) * COALESCE(ii.rate, 0))) AS total_revenue,
        COUNT(DISTINCT i.customer_id)::INTEGER AS buyer_count
    FROM public.invoice_items ii
    JOIN public.invoices i ON i.id = ii.invoice_id
    LEFT JOIN public.products p
        ON p.id = ii.product_id OR LOWER(TRIM(p.brand_name)) = LOWER(TRIM(ii.product_name))
    GROUP BY COALESCE(ii.product_id, p.id), LOWER(TRIM(COALESCE(p.brand_name, ii.product_name)))
)
SELECT
    resolved_product_id AS product_id,
    product_key,
    brand_name,
    packing,
    segment,
    ptr_rate,
    CASE
        WHEN segment IN ('Antibiotics', 'Gastroenterology') THEN '10+1'
        WHEN segment IN ('Cardiology', 'Diabetology') THEN '10+1 Slab'
        ELSE 'Std PTR'
    END AS scheme_label,
    units_90d,
    revenue_90d,
    total_units,
    total_revenue,
    buyer_count,
    ROW_NUMBER() OVER (ORDER BY revenue_90d DESC, total_revenue DESC, units_90d DESC)::INTEGER AS national_rank
FROM inv_agg;

GRANT SELECT ON public.client_product_intelligence TO authenticated;
GRANT SELECT ON public.company_top_skus TO authenticated;


-- ============================================================================
-- 4. PARAMETERIZED TIME-SERIES SALES QUERY WITH CUSTOM DATE BOUNDARIES
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_client_sales_timeseries(
    p_client_id UUID,
    p_start_date DATE,
    p_end_date DATE,
    p_granularity TEXT DEFAULT 'monthly'
)
RETURNS TABLE (
    period_key TEXT,
    period_label TEXT,
    period_start DATE,
    current_amount NUMERIC,
    prev_year_amount NUMERIC,
    order_count INTEGER
)
LANGUAGE sql
STABLE
SECURITY INVOKER
AS $$
WITH norm AS (
    SELECT
        CASE WHEN LOWER(COALESCE(p_granularity, 'monthly')) = 'yearly' THEN 'year' ELSE 'month' END AS step_unit,
        LEAST(p_start_date, p_end_date) AS s_date,
        GREATEST(p_start_date, p_end_date) AS e_date
),
buckets AS (
    SELECT
        gs::DATE AS bucket_start,
        norm.step_unit,
        norm.s_date,
        norm.e_date
    FROM norm,
    LATERAL generate_series(
        date_trunc(norm.step_unit, norm.s_date::TIMESTAMP)::DATE,
        date_trunc(norm.step_unit, norm.e_date::TIMESTAMP)::DATE,
        CASE WHEN norm.step_unit = 'year' THEN INTERVAL '1 year' ELSE INTERVAL '1 month' END
    ) AS gs
),
cur_sales AS (
    SELECT
        date_trunc(norm.step_unit, s.date::TIMESTAMP)::DATE AS bucket_start,
        SUM(COALESCE(s.amount, 0)) AS total_amt,
        COUNT(*)::INTEGER AS cnt
    FROM public.sales s, norm
    WHERE s.customer_id = p_client_id
      AND s.date >= norm.s_date
      AND s.date <= norm.e_date
    GROUP BY 1
),
yoy_sales AS (
    SELECT
        (date_trunc(norm.step_unit, s.date::TIMESTAMP) + INTERVAL '1 year')::DATE AS aligned_bucket_start,
        SUM(COALESCE(s.amount, 0)) AS total_amt
    FROM public.sales s, norm
    WHERE s.customer_id = p_client_id
      AND s.date >= (norm.s_date - INTERVAL '1 year')::DATE
      AND s.date <= (norm.e_date - INTERVAL '1 year')::DATE
    GROUP BY 1
)
SELECT
    CASE
        WHEN b.step_unit = 'year' THEN TO_CHAR(b.bucket_start, 'YYYY')
        ELSE TO_CHAR(b.bucket_start, 'YYYY-MM')
    END AS period_key,
    CASE
        WHEN b.step_unit = 'year' THEN TO_CHAR(b.bucket_start, 'YYYY')
        ELSE TO_CHAR(b.bucket_start, 'Mon YY')
    END AS period_label,
    b.bucket_start AS period_start,
    COALESCE(cs.total_amt, 0)::NUMERIC AS current_amount,
    COALESCE(ys.total_amt, 0)::NUMERIC AS prev_year_amount,
    COALESCE(cs.cnt, 0)::INTEGER AS order_count
FROM buckets b
LEFT JOIN cur_sales cs ON cs.bucket_start = b.bucket_start
LEFT JOIN yoy_sales ys ON ys.aligned_bucket_start = b.bucket_start
ORDER BY b.bucket_start ASC;
$$;

GRANT EXECUTE ON FUNCTION public.get_client_sales_timeseries(UUID, DATE, DATE, TEXT) TO authenticated;

COMMIT;
