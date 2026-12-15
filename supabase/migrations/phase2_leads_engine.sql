-- ============================================================================
-- MADROSC CRM — PHASE 2: LEADS & GROWTH (PRE-CONVERSION FRANCHISE ENGINE)
-- Target Supabase project: uxstrrdgyqdrcrpqtkwq
-- Strictly additive & idempotent. Zero regression on Phase 1 tables/views.
-- ============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- 0. NORMALIZATION HELPERS
-- ============================================================================

CREATE OR REPLACE FUNCTION public.normalize_indian_phone(raw TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT RIGHT(REGEXP_REPLACE(COALESCE(raw, ''), '\D', '', 'g'), 10);
$$;

CREATE OR REPLACE FUNCTION public.normalize_district_key(raw TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT LOWER(TRIM(REGEXP_REPLACE(REGEXP_REPLACE(COALESCE(raw, ''), '\([^)]*\)', '', 'g'), '[^a-zA-Z0-9]+', ' ', 'g')));
$$;

-- ============================================================================
-- 1. MASTER 36-STATE/UT + ~800-DISTRICT DIRECTORY TABLE
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.master_districts (
    state TEXT NOT NULL,
    district TEXT NOT NULL,
    is_ut BOOLEAN NOT NULL DEFAULT FALSE,
    PRIMARY KEY (state, district)
);

ALTER TABLE public.master_districts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "master_districts_select_authenticated" ON public.master_districts;
CREATE POLICY "master_districts_select_authenticated"
    ON public.master_districts FOR SELECT
    TO authenticated
    USING (auth.uid() IS NOT NULL);

INSERT INTO public.master_districts (state, district, is_ut)
VALUES
    ('Andhra Pradesh', 'Alluri Sitharama Raju', FALSE),
    ('Andhra Pradesh', 'Anakapalli', FALSE),
    ('Andhra Pradesh', 'Ananthapuramu', FALSE),
    ('Andhra Pradesh', 'Annamayya', FALSE),
    ('Andhra Pradesh', 'Bapatla', FALSE),
    ('Andhra Pradesh', 'Chittoor', FALSE),
    ('Andhra Pradesh', 'Dr. B.R. Ambedkar Konaseema', FALSE),
    ('Andhra Pradesh', 'East Godavari', FALSE),
    ('Andhra Pradesh', 'Eluru', FALSE),
    ('Andhra Pradesh', 'Guntur', FALSE),
    ('Andhra Pradesh', 'Kakinada', FALSE),
    ('Andhra Pradesh', 'Krishna', FALSE),
    ('Andhra Pradesh', 'Kurnool', FALSE),
    ('Andhra Pradesh', 'Nandyal', FALSE),
    ('Andhra Pradesh', 'NTR', FALSE),
    ('Andhra Pradesh', 'Palnadu', FALSE),
    ('Andhra Pradesh', 'Parvathipuram Manyam', FALSE),
    ('Andhra Pradesh', 'Prakasam', FALSE),
    ('Andhra Pradesh', 'Sri Potti Sriramulu Nellore', FALSE),
    ('Andhra Pradesh', 'Sri Sathya Sai', FALSE),
    ('Andhra Pradesh', 'Srikakulam', FALSE),
    ('Andhra Pradesh', 'Tirupati', FALSE),
    ('Andhra Pradesh', 'Visakhapatnam', FALSE),
    ('Andhra Pradesh', 'Vizianagaram', FALSE),
    ('Andhra Pradesh', 'West Godavari', FALSE),
    ('Andhra Pradesh', 'Y.S.R. Kadapa', FALSE),
    ('Arunachal Pradesh', 'Anjaw', FALSE),
    ('Arunachal Pradesh', 'Bichom', FALSE),
    ('Arunachal Pradesh', 'Changlang', FALSE),
    ('Arunachal Pradesh', 'Dibang Valley', FALSE),
    ('Arunachal Pradesh', 'East Kameng', FALSE),
    ('Arunachal Pradesh', 'East Siang', FALSE),
    ('Arunachal Pradesh', 'Kamle', FALSE),
    ('Arunachal Pradesh', 'Keyi Panyor', FALSE),
    ('Arunachal Pradesh', 'Kra Daadi', FALSE),
    ('Arunachal Pradesh', 'Kurung Kumey', FALSE),
    ('Arunachal Pradesh', 'Lepa Rada', FALSE),
    ('Arunachal Pradesh', 'Lohit', FALSE),
    ('Arunachal Pradesh', 'Longding', FALSE),
    ('Arunachal Pradesh', 'Lower Dibang Valley', FALSE),
    ('Arunachal Pradesh', 'Lower Siang', FALSE),
    ('Arunachal Pradesh', 'Lower Subansiri', FALSE),
    ('Arunachal Pradesh', 'Namsai', FALSE),
    ('Arunachal Pradesh', 'Pakke-Kessang', FALSE),
    ('Arunachal Pradesh', 'Papum Pare', FALSE),
    ('Arunachal Pradesh', 'Shi Yomi', FALSE),
    ('Arunachal Pradesh', 'Siang', FALSE),
    ('Arunachal Pradesh', 'Tawang', FALSE),
    ('Arunachal Pradesh', 'Tirap', FALSE),
    ('Arunachal Pradesh', 'Upper Siang', FALSE),
    ('Arunachal Pradesh', 'Upper Subansiri', FALSE),
    ('Arunachal Pradesh', 'West Kameng', FALSE),
    ('Arunachal Pradesh', 'West Siang', FALSE),
    ('Assam', 'Bajali', FALSE),
    ('Assam', 'Baksa', FALSE),
    ('Assam', 'Barpeta', FALSE),
    ('Assam', 'Biswanath', FALSE),
    ('Assam', 'Bongaigaon', FALSE),
    ('Assam', 'Cachar', FALSE),
    ('Assam', 'Charaideo', FALSE),
    ('Assam', 'Chirang', FALSE),
    ('Assam', 'Darrang', FALSE),
    ('Assam', 'Dhemaji', FALSE),
    ('Assam', 'Dhubri', FALSE),
    ('Assam', 'Dibrugarh', FALSE),
    ('Assam', 'Dima Hasao', FALSE),
    ('Assam', 'Goalpara', FALSE),
    ('Assam', 'Golaghat', FALSE),
    ('Assam', 'Hailakandi', FALSE),
    ('Assam', 'Hojai', FALSE),
    ('Assam', 'Jorhat', FALSE),
    ('Assam', 'Kamrup', FALSE),
    ('Assam', 'Kamrup Metropolitan', FALSE),
    ('Assam', 'Karbi Anglong', FALSE),
    ('Assam', 'Karimganj', FALSE),
    ('Assam', 'Kokrajhar', FALSE),
    ('Assam', 'Lakhimpur', FALSE),
    ('Assam', 'Majuli', FALSE),
    ('Assam', 'Morigaon', FALSE),
    ('Assam', 'Nagaon', FALSE),
    ('Assam', 'Nalbari', FALSE),
    ('Assam', 'Sivasagar', FALSE),
    ('Assam', 'Sonitpur', FALSE),
    ('Assam', 'South Salmara-Mankachar', FALSE),
    ('Assam', 'Tamulpur', FALSE),
    ('Assam', 'Tinsukia', FALSE),
    ('Assam', 'Udalguri', FALSE),
    ('Assam', 'West Karbi Anglong', FALSE),
    ('Bihar', 'Araria', FALSE),
    ('Bihar', 'Arwal', FALSE),
    ('Bihar', 'Aurangabad', FALSE),
    ('Bihar', 'Banka', FALSE),
    ('Bihar', 'Begusarai', FALSE),
    ('Bihar', 'Bhagalpur', FALSE),
    ('Bihar', 'Bhojpur', FALSE),
    ('Bihar', 'Buxar', FALSE),
    ('Bihar', 'Darbhanga', FALSE),
    ('Bihar', 'East Champaran (Motihari)', FALSE),
    ('Bihar', 'Gaya', FALSE),
    ('Bihar', 'Gopalganj', FALSE),
    ('Bihar', 'Jamui', FALSE),
    ('Bihar', 'Jehanabad', FALSE),
    ('Bihar', 'Kaimur (Bhabua)', FALSE),
    ('Bihar', 'Katihar', FALSE),
    ('Bihar', 'Khagaria', FALSE),
    ('Bihar', 'Kishanganj', FALSE),
    ('Bihar', 'Lakhisarai', FALSE),
    ('Bihar', 'Madhepura', FALSE),
    ('Bihar', 'Madhubani', FALSE),
    ('Bihar', 'Munger (Monghyr)', FALSE),
    ('Bihar', 'Muzaffarpur', FALSE),
    ('Bihar', 'Nalanda', FALSE),
    ('Bihar', 'Nawada', FALSE),
    ('Bihar', 'Patna', FALSE),
    ('Bihar', 'Purnia (Purnea)', FALSE),
    ('Bihar', 'Rohtas', FALSE),
    ('Bihar', 'Saharsa', FALSE),
    ('Bihar', 'Samastipur', FALSE),
    ('Bihar', 'Saran', FALSE),
    ('Bihar', 'Sheikhpura', FALSE),
    ('Bihar', 'Sheohar', FALSE),
    ('Bihar', 'Sitamarhi', FALSE),
    ('Bihar', 'Siwan', FALSE),
    ('Bihar', 'Supaul', FALSE),
    ('Bihar', 'Vaishali', FALSE),
    ('Bihar', 'West Champaran', FALSE),
    ('Chhattisgarh', 'Balod', FALSE),
    ('Chhattisgarh', 'Baloda Bazar-Bhatapara', FALSE),
    ('Chhattisgarh', 'Balrampur-Ramanujganj', FALSE),
    ('Chhattisgarh', 'Bastar', FALSE),
    ('Chhattisgarh', 'Bemetara', FALSE),
    ('Chhattisgarh', 'Bijapur', FALSE),
    ('Chhattisgarh', 'Bilaspur', FALSE),
    ('Chhattisgarh', 'Dantewada (South Bastar)', FALSE),
    ('Chhattisgarh', 'Dhamtari', FALSE),
    ('Chhattisgarh', 'Durg', FALSE),
    ('Chhattisgarh', 'Gariaband', FALSE),
    ('Chhattisgarh', 'Gaurela-Pendra-Marwahi', FALSE),
    ('Chhattisgarh', 'Janjgir-Champa', FALSE),
    ('Chhattisgarh', 'Jashpur', FALSE),
    ('Chhattisgarh', 'Kabirdham (Kawardha)', FALSE),
    ('Chhattisgarh', 'Kanker (North Bastar)', FALSE),
    ('Chhattisgarh', 'Khairagarh-Chhuikhadan-Gandai', FALSE),
    ('Chhattisgarh', 'Kondagaon', FALSE),
    ('Chhattisgarh', 'Korba', FALSE),
    ('Chhattisgarh', 'Koriya', FALSE),
    ('Chhattisgarh', 'Mahasamund', FALSE),
    ('Chhattisgarh', 'Manendragarh-Chirmiri-Bharatpur', FALSE),
    ('Chhattisgarh', 'Mohla-Manpur-Ambagarh Chowki', FALSE),
    ('Chhattisgarh', 'Mungeli', FALSE),
    ('Chhattisgarh', 'Narayanpur', FALSE),
    ('Chhattisgarh', 'Raigarh', FALSE),
    ('Chhattisgarh', 'Raipur', FALSE),
    ('Chhattisgarh', 'Rajnandgaon', FALSE),
    ('Chhattisgarh', 'Sakti', FALSE),
    ('Chhattisgarh', 'Sarangarh-Bilaigarh', FALSE),
    ('Chhattisgarh', 'Sukma', FALSE),
    ('Chhattisgarh', 'Surajpur', FALSE),
    ('Chhattisgarh', 'Surguja', FALSE),
    ('Goa', 'North Goa', FALSE),
    ('Goa', 'South Goa', FALSE),
    ('Gujarat', 'Ahmedabad', FALSE),
    ('Gujarat', 'Amreli', FALSE),
    ('Gujarat', 'Anand', FALSE),
    ('Gujarat', 'Aravalli', FALSE),
    ('Gujarat', 'Banaskantha (Palanpur)', FALSE),
    ('Gujarat', 'Bharuch', FALSE),
    ('Gujarat', 'Bhavnagar', FALSE),
    ('Gujarat', 'Botad', FALSE),
    ('Gujarat', 'Chhota Udepur', FALSE),
    ('Gujarat', 'Dahod', FALSE),
    ('Gujarat', 'Dang (Ahwa)', FALSE),
    ('Gujarat', 'Devbhoomi Dwarka', FALSE),
    ('Gujarat', 'Gandhinagar', FALSE),
    ('Gujarat', 'Gir Somnath', FALSE),
    ('Gujarat', 'Jamnagar', FALSE),
    ('Gujarat', 'Junagadh', FALSE),
    ('Gujarat', 'Kachchh', FALSE),
    ('Gujarat', 'Kheda (Nadiad)', FALSE),
    ('Gujarat', 'Mahisagar', FALSE),
    ('Gujarat', 'Mehsana', FALSE),
    ('Gujarat', 'Morbi', FALSE),
    ('Gujarat', 'Narmada (Rajpipla)', FALSE),
    ('Gujarat', 'Navsari', FALSE),
    ('Gujarat', 'Panchmahal (Godhra)', FALSE),
    ('Gujarat', 'Patan', FALSE),
    ('Gujarat', 'Porbandar', FALSE),
    ('Gujarat', 'Rajkot', FALSE),
    ('Gujarat', 'Sabarkantha (Himmatnagar)', FALSE),
    ('Gujarat', 'Surat', FALSE),
    ('Gujarat', 'Surendranagar', FALSE),
    ('Gujarat', 'Tapi (Vyara)', FALSE),
    ('Gujarat', 'Vadodara', FALSE),
    ('Gujarat', 'Valsad', FALSE),
    ('Haryana', 'Ambala', FALSE),
    ('Haryana', 'Bhiwani', FALSE),
    ('Haryana', 'Charkhi Dadri', FALSE),
    ('Haryana', 'Faridabad', FALSE),
    ('Haryana', 'Fatehabad', FALSE),
    ('Haryana', 'Gurugram (Gurgaon)', FALSE),
    ('Haryana', 'Hisar', FALSE),
    ('Haryana', 'Jhajjar', FALSE),
    ('Haryana', 'Jind', FALSE),
    ('Haryana', 'Kaithal', FALSE),
    ('Haryana', 'Karnal', FALSE),
    ('Haryana', 'Kurukshetra', FALSE),
    ('Haryana', 'Mahendragarh', FALSE),
    ('Haryana', 'Nuh', FALSE),
    ('Haryana', 'Palwal', FALSE),
    ('Haryana', 'Panchkula', FALSE),
    ('Haryana', 'Panipat', FALSE),
    ('Haryana', 'Rewari', FALSE),
    ('Haryana', 'Rohtak', FALSE),
    ('Haryana', 'Sirsa', FALSE),
    ('Haryana', 'Sonipat', FALSE),
    ('Haryana', 'Yamunanagar', FALSE),
    ('Himachal Pradesh', 'Bilaspur', FALSE),
    ('Himachal Pradesh', 'Chamba', FALSE),
    ('Himachal Pradesh', 'Hamirpur', FALSE),
    ('Himachal Pradesh', 'Kangra', FALSE),
    ('Himachal Pradesh', 'Kinnaur', FALSE),
    ('Himachal Pradesh', 'Kullu', FALSE),
    ('Himachal Pradesh', 'Lahaul and Spiti', FALSE),
    ('Himachal Pradesh', 'Mandi', FALSE),
    ('Himachal Pradesh', 'Shimla', FALSE),
    ('Himachal Pradesh', 'Sirmaur', FALSE),
    ('Himachal Pradesh', 'Solan', FALSE),
    ('Himachal Pradesh', 'Una', FALSE),
    ('Jharkhand', 'Bokaro', FALSE),
    ('Jharkhand', 'Chatra', FALSE),
    ('Jharkhand', 'Deoghar', FALSE),
    ('Jharkhand', 'Dhanbad', FALSE),
    ('Jharkhand', 'Dumka', FALSE),
    ('Jharkhand', 'East Singhbhum', FALSE),
    ('Jharkhand', 'Garhwa', FALSE),
    ('Jharkhand', 'Giridih', FALSE),
    ('Jharkhand', 'Godda', FALSE),
    ('Jharkhand', 'Gumla', FALSE),
    ('Jharkhand', 'Hazaribagh', FALSE),
    ('Jharkhand', 'Jamtara', FALSE),
    ('Jharkhand', 'Khunti', FALSE),
    ('Jharkhand', 'Koderma', FALSE),
    ('Jharkhand', 'Latehar', FALSE),
    ('Jharkhand', 'Lohardaga', FALSE),
    ('Jharkhand', 'Pakur', FALSE),
    ('Jharkhand', 'Palamu', FALSE),
    ('Jharkhand', 'Ramgarh', FALSE),
    ('Jharkhand', 'Ranchi', FALSE),
    ('Jharkhand', 'Sahibganj', FALSE),
    ('Jharkhand', 'Seraikela Kharsawan', FALSE),
    ('Jharkhand', 'Simdega', FALSE),
    ('Jharkhand', 'West Singhbhum', FALSE),
    ('Karnataka', 'Bagalkot', FALSE),
    ('Karnataka', 'Ballari (Bellary)', FALSE),
    ('Karnataka', 'Belagavi (Belgaum)', FALSE),
    ('Karnataka', 'Bengaluru Rural', FALSE),
    ('Karnataka', 'Bengaluru Urban', FALSE),
    ('Karnataka', 'Bidar', FALSE),
    ('Karnataka', 'Chamarajanagar', FALSE),
    ('Karnataka', 'Chikkaballapur', FALSE),
    ('Karnataka', 'Chikkamagaluru (Chikmagalur)', FALSE),
    ('Karnataka', 'Chitradurga', FALSE),
    ('Karnataka', 'Dakshina Kannada', FALSE),
    ('Karnataka', 'Davanagere', FALSE),
    ('Karnataka', 'Dharwad', FALSE),
    ('Karnataka', 'Gadag', FALSE),
    ('Karnataka', 'Hassan', FALSE),
    ('Karnataka', 'Haveri', FALSE),
    ('Karnataka', 'Kalaburagi (Gulbarga)', FALSE),
    ('Karnataka', 'Kodagu', FALSE),
    ('Karnataka', 'Kolar', FALSE),
    ('Karnataka', 'Koppal', FALSE),
    ('Karnataka', 'Mandya', FALSE),
    ('Karnataka', 'Mysuru (Mysore)', FALSE),
    ('Karnataka', 'Raichur', FALSE),
    ('Karnataka', 'Ramanagara', FALSE),
    ('Karnataka', 'Shivamogga (Shimoga)', FALSE),
    ('Karnataka', 'Tumakuru (Tumkur)', FALSE),
    ('Karnataka', 'Udupi', FALSE),
    ('Karnataka', 'Uttara Kannada (Karwar)', FALSE),
    ('Karnataka', 'Vijayanagara', FALSE),
    ('Karnataka', 'Vijayapura (Bijapur)', FALSE),
    ('Karnataka', 'Yadgir', FALSE),
    ('Kerala', 'Alappuzha', FALSE),
    ('Kerala', 'Ernakulam', FALSE),
    ('Kerala', 'Idukki', FALSE),
    ('Kerala', 'Kannur', FALSE),
    ('Kerala', 'Kasaragod', FALSE),
    ('Kerala', 'Kollam', FALSE),
    ('Kerala', 'Kottayam', FALSE),
    ('Kerala', 'Kozhikode', FALSE),
    ('Kerala', 'Malappuram', FALSE),
    ('Kerala', 'Palakkad', FALSE),
    ('Kerala', 'Pathanamthitta', FALSE),
    ('Kerala', 'Thiruvananthapuram', FALSE),
    ('Kerala', 'Thrissur', FALSE),
    ('Kerala', 'Wayanad', FALSE),
    ('Madhya Pradesh', 'Agar Malwa', FALSE),
    ('Madhya Pradesh', 'Alirajpur', FALSE),
    ('Madhya Pradesh', 'Anuppur', FALSE),
    ('Madhya Pradesh', 'Ashoknagar', FALSE),
    ('Madhya Pradesh', 'Balaghat', FALSE),
    ('Madhya Pradesh', 'Barwani', FALSE),
    ('Madhya Pradesh', 'Betul', FALSE),
    ('Madhya Pradesh', 'Bhind', FALSE),
    ('Madhya Pradesh', 'Bhopal', FALSE),
    ('Madhya Pradesh', 'Burhanpur', FALSE),
    ('Madhya Pradesh', 'Chhatarpur', FALSE),
    ('Madhya Pradesh', 'Chhindwara', FALSE),
    ('Madhya Pradesh', 'Damoh', FALSE),
    ('Madhya Pradesh', 'Datia', FALSE),
    ('Madhya Pradesh', 'Dewas', FALSE),
    ('Madhya Pradesh', 'Dhar', FALSE),
    ('Madhya Pradesh', 'Dindori', FALSE),
    ('Madhya Pradesh', 'Guna', FALSE),
    ('Madhya Pradesh', 'Gwalior', FALSE),
    ('Madhya Pradesh', 'Harda', FALSE),
    ('Madhya Pradesh', 'Indore', FALSE),
    ('Madhya Pradesh', 'Jabalpur', FALSE),
    ('Madhya Pradesh', 'Jhabua', FALSE),
    ('Madhya Pradesh', 'Katni', FALSE),
    ('Madhya Pradesh', 'Khandwa', FALSE),
    ('Madhya Pradesh', 'Khargone', FALSE),
    ('Madhya Pradesh', 'Maihar', FALSE),
    ('Madhya Pradesh', 'Mandla', FALSE),
    ('Madhya Pradesh', 'Mandsaur', FALSE),
    ('Madhya Pradesh', 'Mauganj', FALSE),
    ('Madhya Pradesh', 'Morena', FALSE),
    ('Madhya Pradesh', 'Narmadapuram (Hoshangabad)', FALSE),
    ('Madhya Pradesh', 'Narsinghpur', FALSE),
    ('Madhya Pradesh', 'Neemuch', FALSE),
    ('Madhya Pradesh', 'Niwari', FALSE),
    ('Madhya Pradesh', 'Pandhurna', FALSE),
    ('Madhya Pradesh', 'Panna', FALSE),
    ('Madhya Pradesh', 'Raisen', FALSE),
    ('Madhya Pradesh', 'Rajgarh', FALSE),
    ('Madhya Pradesh', 'Ratlam', FALSE),
    ('Madhya Pradesh', 'Rewa', FALSE),
    ('Madhya Pradesh', 'Sagar', FALSE),
    ('Madhya Pradesh', 'Satna', FALSE),
    ('Madhya Pradesh', 'Sehore', FALSE),
    ('Madhya Pradesh', 'Seoni', FALSE),
    ('Madhya Pradesh', 'Shahdol', FALSE),
    ('Madhya Pradesh', 'Shajapur', FALSE),
    ('Madhya Pradesh', 'Sheopur', FALSE),
    ('Madhya Pradesh', 'Shivpuri', FALSE),
    ('Madhya Pradesh', 'Sidhi', FALSE),
    ('Madhya Pradesh', 'Singrauli', FALSE),
    ('Madhya Pradesh', 'Tikamgarh', FALSE),
    ('Madhya Pradesh', 'Ujjain', FALSE),
    ('Madhya Pradesh', 'Umaria', FALSE),
    ('Madhya Pradesh', 'Vidisha', FALSE),
    ('Maharashtra', 'Ahilyanagar (Ahmednagar)', FALSE),
    ('Maharashtra', 'Akola', FALSE),
    ('Maharashtra', 'Amravati', FALSE),
    ('Maharashtra', 'Beed', FALSE),
    ('Maharashtra', 'Bhandara', FALSE),
    ('Maharashtra', 'Buldhana', FALSE),
    ('Maharashtra', 'Chandrapur', FALSE),
    ('Maharashtra', 'Chhatrapati Sambhajinagar (Aurangabad)', FALSE),
    ('Maharashtra', 'Dharashiv (Osmanabad)', FALSE),
    ('Maharashtra', 'Dhule', FALSE),
    ('Maharashtra', 'Gadchiroli', FALSE),
    ('Maharashtra', 'Gondia', FALSE),
    ('Maharashtra', 'Hingoli', FALSE),
    ('Maharashtra', 'Jalgaon', FALSE),
    ('Maharashtra', 'Jalna', FALSE),
    ('Maharashtra', 'Kolhapur', FALSE),
    ('Maharashtra', 'Latur', FALSE),
    ('Maharashtra', 'Mumbai', FALSE),
    ('Maharashtra', 'Mumbai Suburban', FALSE),
    ('Maharashtra', 'Nagpur', FALSE),
    ('Maharashtra', 'Nanded', FALSE),
    ('Maharashtra', 'Nandurbar', FALSE),
    ('Maharashtra', 'Nashik', FALSE),
    ('Maharashtra', 'Palghar', FALSE),
    ('Maharashtra', 'Parbhani', FALSE),
    ('Maharashtra', 'Pune', FALSE),
    ('Maharashtra', 'Raigad', FALSE),
    ('Maharashtra', 'Ratnagiri', FALSE),
    ('Maharashtra', 'Sangli', FALSE),
    ('Maharashtra', 'Satara', FALSE),
    ('Maharashtra', 'Sindhudurg', FALSE),
    ('Maharashtra', 'Solapur', FALSE),
    ('Maharashtra', 'Thane', FALSE),
    ('Maharashtra', 'Wardha', FALSE),
    ('Maharashtra', 'Washim', FALSE),
    ('Maharashtra', 'Yavatmal', FALSE),
    ('Manipur', 'Bishnupur', FALSE),
    ('Manipur', 'Chandel', FALSE),
    ('Manipur', 'Churachandpur', FALSE),
    ('Manipur', 'Imphal East', FALSE),
    ('Manipur', 'Imphal West', FALSE),
    ('Manipur', 'Jiribam', FALSE),
    ('Manipur', 'Kakching', FALSE),
    ('Manipur', 'Kamjong', FALSE),
    ('Manipur', 'Kangpokpi', FALSE),
    ('Manipur', 'Noney', FALSE),
    ('Manipur', 'Pherzawl', FALSE),
    ('Manipur', 'Senapati', FALSE),
    ('Manipur', 'Tamenglong', FALSE),
    ('Manipur', 'Tengnoupal', FALSE),
    ('Manipur', 'Thoubal', FALSE),
    ('Manipur', 'Ukhrul', FALSE),
    ('Meghalaya', 'East Garo Hills', FALSE),
    ('Meghalaya', 'East Jaintia Hills', FALSE),
    ('Meghalaya', 'East Khasi Hills', FALSE),
    ('Meghalaya', 'Eastern West Khasi Hills', FALSE),
    ('Meghalaya', 'North Garo Hills', FALSE),
    ('Meghalaya', 'Ri Bhoi', FALSE),
    ('Meghalaya', 'South Garo Hills', FALSE),
    ('Meghalaya', 'South West Garo Hills', FALSE),
    ('Meghalaya', 'South West Khasi Hills', FALSE),
    ('Meghalaya', 'West Garo Hills', FALSE),
    ('Meghalaya', 'West Jaintia Hills', FALSE),
    ('Meghalaya', 'West Khasi Hills', FALSE),
    ('Mizoram', 'Aizawl', FALSE),
    ('Mizoram', 'Champhai', FALSE),
    ('Mizoram', 'Hnahthial', FALSE),
    ('Mizoram', 'Khawzawl', FALSE),
    ('Mizoram', 'Kolasib', FALSE),
    ('Mizoram', 'Lawngtlai', FALSE),
    ('Mizoram', 'Lunglei', FALSE),
    ('Mizoram', 'Mamit', FALSE),
    ('Mizoram', 'Saitual', FALSE),
    ('Mizoram', 'Serchhip', FALSE),
    ('Mizoram', 'Siaha', FALSE),
    ('Nagaland', 'Chümoukedima', FALSE),
    ('Nagaland', 'Dimapur', FALSE),
    ('Nagaland', 'Kiphire', FALSE),
    ('Nagaland', 'Kohima', FALSE),
    ('Nagaland', 'Longleng', FALSE),
    ('Nagaland', 'Mokokchung', FALSE),
    ('Nagaland', 'Mon', FALSE),
    ('Nagaland', 'Niuland', FALSE),
    ('Nagaland', 'Noklak', FALSE),
    ('Nagaland', 'Peren', FALSE),
    ('Nagaland', 'Phek', FALSE),
    ('Nagaland', 'Shamator', FALSE),
    ('Nagaland', 'Tseminyü', FALSE),
    ('Nagaland', 'Tuensang', FALSE),
    ('Nagaland', 'Wokha', FALSE),
    ('Nagaland', 'Zunheboto', FALSE),
    ('Odisha', 'Angul', FALSE),
    ('Odisha', 'Balangir', FALSE),
    ('Odisha', 'Balasore', FALSE),
    ('Odisha', 'Bargarh', FALSE),
    ('Odisha', 'Bhadrak', FALSE),
    ('Odisha', 'Boudh', FALSE),
    ('Odisha', 'Cuttack', FALSE),
    ('Odisha', 'Deogarh', FALSE),
    ('Odisha', 'Dhenkanal', FALSE),
    ('Odisha', 'Gajapati', FALSE),
    ('Odisha', 'Ganjam', FALSE),
    ('Odisha', 'Jagatsinghpur', FALSE),
    ('Odisha', 'Jajpur', FALSE),
    ('Odisha', 'Jharsuguda', FALSE),
    ('Odisha', 'Kalahandi', FALSE),
    ('Odisha', 'Kandhamal', FALSE),
    ('Odisha', 'Kendrapara', FALSE),
    ('Odisha', 'Kendujhar (Keonjhar)', FALSE),
    ('Odisha', 'Khordha', FALSE),
    ('Odisha', 'Koraput', FALSE),
    ('Odisha', 'Malkangiri', FALSE),
    ('Odisha', 'Mayurbhanj', FALSE),
    ('Odisha', 'Nabarangpur', FALSE),
    ('Odisha', 'Nayagarh', FALSE),
    ('Odisha', 'Nuapada', FALSE),
    ('Odisha', 'Puri', FALSE),
    ('Odisha', 'Rayagada', FALSE),
    ('Odisha', 'Sambalpur', FALSE),
    ('Odisha', 'Subarnapur (Sonepur)', FALSE),
    ('Odisha', 'Sundargarh', FALSE),
    ('Punjab', 'Amritsar', FALSE),
    ('Punjab', 'Barnala', FALSE),
    ('Punjab', 'Bathinda', FALSE),
    ('Punjab', 'Faridkot', FALSE),
    ('Punjab', 'Fatehgarh Sahib', FALSE),
    ('Punjab', 'Fazilka', FALSE),
    ('Punjab', 'Ferozepur', FALSE),
    ('Punjab', 'Gurdaspur', FALSE),
    ('Punjab', 'Hoshiarpur', FALSE),
    ('Punjab', 'Jalandhar', FALSE),
    ('Punjab', 'Kapurthala', FALSE),
    ('Punjab', 'Ludhiana', FALSE),
    ('Punjab', 'Malerkotla', FALSE),
    ('Punjab', 'Mansa', FALSE),
    ('Punjab', 'Moga', FALSE),
    ('Punjab', 'Pathankot', FALSE),
    ('Punjab', 'Patiala', FALSE),
    ('Punjab', 'Rupnagar', FALSE),
    ('Punjab', 'Sahibzada Ajit Singh Nagar (Mohali)', FALSE),
    ('Punjab', 'Sangrur', FALSE),
    ('Punjab', 'Shahid Bhagat Singh Nagar (Nawanshahr)', FALSE),
    ('Punjab', 'Sri Muktsar Sahib', FALSE),
    ('Punjab', 'Tarn Taran', FALSE),
    ('Rajasthan', 'Ajmer', FALSE),
    ('Rajasthan', 'Alwar', FALSE),
    ('Rajasthan', 'Anupgarh', FALSE),
    ('Rajasthan', 'Balotra', FALSE),
    ('Rajasthan', 'Banswara', FALSE),
    ('Rajasthan', 'Baran', FALSE),
    ('Rajasthan', 'Barmer', FALSE),
    ('Rajasthan', 'Beawar', FALSE),
    ('Rajasthan', 'Bharatpur', FALSE),
    ('Rajasthan', 'Bhilwara', FALSE),
    ('Rajasthan', 'Bikaner', FALSE),
    ('Rajasthan', 'Bundi', FALSE),
    ('Rajasthan', 'Chittorgarh', FALSE),
    ('Rajasthan', 'Churu', FALSE),
    ('Rajasthan', 'Dausa', FALSE),
    ('Rajasthan', 'Deeg', FALSE),
    ('Rajasthan', 'Dholpur', FALSE),
    ('Rajasthan', 'Didwana-Kuchaman', FALSE),
    ('Rajasthan', 'Dudu', FALSE),
    ('Rajasthan', 'Dungarpur', FALSE),
    ('Rajasthan', 'Gangapur City', FALSE),
    ('Rajasthan', 'Hanumangarh', FALSE),
    ('Rajasthan', 'Jaipur', FALSE),
    ('Rajasthan', 'Jaisalmer', FALSE),
    ('Rajasthan', 'Jalore', FALSE),
    ('Rajasthan', 'Jhalawar', FALSE),
    ('Rajasthan', 'Jhunjhunu', FALSE),
    ('Rajasthan', 'Jodhpur', FALSE),
    ('Rajasthan', 'Karauli', FALSE),
    ('Rajasthan', 'Kekri', FALSE),
    ('Rajasthan', 'Khairthal-Tijara', FALSE),
    ('Rajasthan', 'Kota', FALSE),
    ('Rajasthan', 'Kotputli-Behror', FALSE),
    ('Rajasthan', 'Nagaur', FALSE),
    ('Rajasthan', 'Neem Ka Thana', FALSE),
    ('Rajasthan', 'Pali', FALSE),
    ('Rajasthan', 'Phalodi', FALSE),
    ('Rajasthan', 'Pratapgarh', FALSE),
    ('Rajasthan', 'Rajsamand', FALSE),
    ('Rajasthan', 'Salumbar', FALSE),
    ('Rajasthan', 'Sanchore', FALSE),
    ('Rajasthan', 'Sawai Madhopur', FALSE),
    ('Rajasthan', 'Shahpura', FALSE),
    ('Rajasthan', 'Sikar', FALSE),
    ('Rajasthan', 'Sirohi', FALSE),
    ('Rajasthan', 'Sri Ganganagar', FALSE),
    ('Rajasthan', 'Tonk', FALSE),
    ('Rajasthan', 'Udaipur', FALSE),
    ('Sikkim', 'Gangtok', FALSE),
    ('Sikkim', 'Gyalshing', FALSE),
    ('Sikkim', 'Mangan', FALSE),
    ('Sikkim', 'Namchi', FALSE),
    ('Sikkim', 'Pakyong', FALSE),
    ('Sikkim', 'Soreng', FALSE),
    ('Tamil Nadu', 'Ariyalur', FALSE),
    ('Tamil Nadu', 'Chengalpattu', FALSE),
    ('Tamil Nadu', 'Chennai', FALSE),
    ('Tamil Nadu', 'Coimbatore', FALSE),
    ('Tamil Nadu', 'Cuddalore', FALSE),
    ('Tamil Nadu', 'Dharmapuri', FALSE),
    ('Tamil Nadu', 'Dindigul', FALSE),
    ('Tamil Nadu', 'Erode', FALSE),
    ('Tamil Nadu', 'Kallakurichi', FALSE),
    ('Tamil Nadu', 'Kanchipuram', FALSE),
    ('Tamil Nadu', 'Kanyakumari', FALSE),
    ('Tamil Nadu', 'Karur', FALSE),
    ('Tamil Nadu', 'Krishnagiri', FALSE),
    ('Tamil Nadu', 'Madurai', FALSE),
    ('Tamil Nadu', 'Mayiladuthurai', FALSE),
    ('Tamil Nadu', 'Nagapattinam', FALSE),
    ('Tamil Nadu', 'Namakkal', FALSE),
    ('Tamil Nadu', 'Nilgiris', FALSE),
    ('Tamil Nadu', 'Perambalur', FALSE),
    ('Tamil Nadu', 'Pudukkottai', FALSE),
    ('Tamil Nadu', 'Ramanathapuram', FALSE),
    ('Tamil Nadu', 'Ranipet', FALSE),
    ('Tamil Nadu', 'Salem', FALSE),
    ('Tamil Nadu', 'Sivaganga', FALSE),
    ('Tamil Nadu', 'Tenkasi', FALSE),
    ('Tamil Nadu', 'Thanjavur', FALSE),
    ('Tamil Nadu', 'Theni', FALSE),
    ('Tamil Nadu', 'Thoothukudi (Tuticorin)', FALSE),
    ('Tamil Nadu', 'Tiruchirappalli', FALSE),
    ('Tamil Nadu', 'Tirunelveli', FALSE),
    ('Tamil Nadu', 'Tirupattur', FALSE),
    ('Tamil Nadu', 'Tiruppur', FALSE),
    ('Tamil Nadu', 'Tiruvallur', FALSE),
    ('Tamil Nadu', 'Tiruvannamalai', FALSE),
    ('Tamil Nadu', 'Tiruvarur', FALSE),
    ('Tamil Nadu', 'Vellore', FALSE),
    ('Tamil Nadu', 'Viluppuram', FALSE),
    ('Tamil Nadu', 'Virudhunagar', FALSE),
    ('Telangana', 'Adilabad', FALSE),
    ('Telangana', 'Bhadradri Kothagudem', FALSE),
    ('Telangana', 'Hanumakonda', FALSE),
    ('Telangana', 'Hyderabad', FALSE),
    ('Telangana', 'Jagtial', FALSE),
    ('Telangana', 'Jangaon', FALSE),
    ('Telangana', 'Jayashankar Bhupalpally', FALSE),
    ('Telangana', 'Jogulamba Gadwal', FALSE),
    ('Telangana', 'Kamareddy', FALSE),
    ('Telangana', 'Karimnagar', FALSE),
    ('Telangana', 'Khammam', FALSE),
    ('Telangana', 'Kumuram Bheem Asifabad', FALSE),
    ('Telangana', 'Mahabubabad', FALSE),
    ('Telangana', 'Mahabubnagar', FALSE),
    ('Telangana', 'Mancherial', FALSE),
    ('Telangana', 'Medak', FALSE),
    ('Telangana', 'Medchal–Malkajgiri', FALSE),
    ('Telangana', 'Mulugu', FALSE),
    ('Telangana', 'Nagarkurnool', FALSE),
    ('Telangana', 'Nalgonda', FALSE),
    ('Telangana', 'Narayanpet', FALSE),
    ('Telangana', 'Nirmal', FALSE),
    ('Telangana', 'Nizamabad', FALSE),
    ('Telangana', 'Peddapalli', FALSE),
    ('Telangana', 'Rajanna Sircilla', FALSE),
    ('Telangana', 'Ranga Reddy', FALSE),
    ('Telangana', 'Sangareddy', FALSE),
    ('Telangana', 'Siddipet', FALSE),
    ('Telangana', 'Suryapet', FALSE),
    ('Telangana', 'Vikarabad', FALSE),
    ('Telangana', 'Wanaparthy', FALSE),
    ('Telangana', 'Warangal', FALSE),
    ('Telangana', 'Yadadri Bhuvanagiri', FALSE),
    ('Tripura', 'Dhalai', FALSE),
    ('Tripura', 'Gomati', FALSE),
    ('Tripura', 'Khowai', FALSE),
    ('Tripura', 'North Tripura', FALSE),
    ('Tripura', 'Sepahijala', FALSE),
    ('Tripura', 'South Tripura', FALSE),
    ('Tripura', 'Unakoti', FALSE),
    ('Tripura', 'West Tripura', FALSE),
    ('Uttar Pradesh', 'Agra', FALSE),
    ('Uttar Pradesh', 'Aligarh', FALSE),
    ('Uttar Pradesh', 'Ambedkar Nagar', FALSE),
    ('Uttar Pradesh', 'Amethi', FALSE),
    ('Uttar Pradesh', 'Amroha', FALSE),
    ('Uttar Pradesh', 'Auraiya', FALSE),
    ('Uttar Pradesh', 'Ayodhya', FALSE),
    ('Uttar Pradesh', 'Azamgarh', FALSE),
    ('Uttar Pradesh', 'Baghpat', FALSE),
    ('Uttar Pradesh', 'Bahraich', FALSE),
    ('Uttar Pradesh', 'Ballia', FALSE),
    ('Uttar Pradesh', 'Balrampur', FALSE),
    ('Uttar Pradesh', 'Banda', FALSE),
    ('Uttar Pradesh', 'Barabanki', FALSE),
    ('Uttar Pradesh', 'Bareilly', FALSE),
    ('Uttar Pradesh', 'Basti', FALSE),
    ('Uttar Pradesh', 'Bhadohi', FALSE),
    ('Uttar Pradesh', 'Bijnor', FALSE),
    ('Uttar Pradesh', 'Budaun', FALSE),
    ('Uttar Pradesh', 'Bulandshahr', FALSE),
    ('Uttar Pradesh', 'Chandauli', FALSE),
    ('Uttar Pradesh', 'Chitrakoot', FALSE),
    ('Uttar Pradesh', 'Deoria', FALSE),
    ('Uttar Pradesh', 'Etah', FALSE),
    ('Uttar Pradesh', 'Etawah', FALSE),
    ('Uttar Pradesh', 'Farrukhabad', FALSE),
    ('Uttar Pradesh', 'Fatehpur', FALSE),
    ('Uttar Pradesh', 'Firozabad', FALSE),
    ('Uttar Pradesh', 'Gautam Buddha Nagar', FALSE),
    ('Uttar Pradesh', 'Ghaziabad', FALSE),
    ('Uttar Pradesh', 'Ghazipur', FALSE),
    ('Uttar Pradesh', 'Gonda', FALSE),
    ('Uttar Pradesh', 'Gorakhpur', FALSE),
    ('Uttar Pradesh', 'Hamirpur', FALSE),
    ('Uttar Pradesh', 'Hapur', FALSE),
    ('Uttar Pradesh', 'Hardoi', FALSE),
    ('Uttar Pradesh', 'Hathras', FALSE),
    ('Uttar Pradesh', 'Jalaun', FALSE),
    ('Uttar Pradesh', 'Jaunpur', FALSE),
    ('Uttar Pradesh', 'Jhansi', FALSE),
    ('Uttar Pradesh', 'Kannauj', FALSE),
    ('Uttar Pradesh', 'Kanpur Dehat', FALSE),
    ('Uttar Pradesh', 'Kanpur Nagar', FALSE),
    ('Uttar Pradesh', 'Kasganj', FALSE),
    ('Uttar Pradesh', 'Kaushambi', FALSE),
    ('Uttar Pradesh', 'Kushinagar', FALSE),
    ('Uttar Pradesh', 'Lakhimpur Kheri', FALSE),
    ('Uttar Pradesh', 'Lalitpur', FALSE),
    ('Uttar Pradesh', 'Lucknow', FALSE),
    ('Uttar Pradesh', 'Maharajganj', FALSE),
    ('Uttar Pradesh', 'Mahoba', FALSE),
    ('Uttar Pradesh', 'Mainpuri', FALSE),
    ('Uttar Pradesh', 'Mathura', FALSE),
    ('Uttar Pradesh', 'Mau', FALSE),
    ('Uttar Pradesh', 'Meerut', FALSE),
    ('Uttar Pradesh', 'Mirzapur', FALSE),
    ('Uttar Pradesh', 'Moradabad', FALSE),
    ('Uttar Pradesh', 'Muzaffarnagar', FALSE),
    ('Uttar Pradesh', 'Pilibhit', FALSE),
    ('Uttar Pradesh', 'Pratapgarh', FALSE),
    ('Uttar Pradesh', 'Prayagraj', FALSE),
    ('Uttar Pradesh', 'Raebareli', FALSE),
    ('Uttar Pradesh', 'Rampur', FALSE),
    ('Uttar Pradesh', 'Saharanpur', FALSE),
    ('Uttar Pradesh', 'Sambhal', FALSE),
    ('Uttar Pradesh', 'Sant Kabir Nagar', FALSE),
    ('Uttar Pradesh', 'Shahjahanpur', FALSE),
    ('Uttar Pradesh', 'Shamli', FALSE),
    ('Uttar Pradesh', 'Shravasti', FALSE),
    ('Uttar Pradesh', 'Siddharthnagar', FALSE),
    ('Uttar Pradesh', 'Sitapur', FALSE),
    ('Uttar Pradesh', 'Sonbhadra', FALSE),
    ('Uttar Pradesh', 'Sultanpur', FALSE),
    ('Uttar Pradesh', 'Unnao', FALSE),
    ('Uttar Pradesh', 'Varanasi', FALSE),
    ('Uttarakhand', 'Almora', FALSE),
    ('Uttarakhand', 'Bageshwar', FALSE),
    ('Uttarakhand', 'Chamoli', FALSE),
    ('Uttarakhand', 'Champawat', FALSE),
    ('Uttarakhand', 'Dehradun', FALSE),
    ('Uttarakhand', 'Haridwar', FALSE),
    ('Uttarakhand', 'Nainital', FALSE),
    ('Uttarakhand', 'Pauri Garhwal', FALSE),
    ('Uttarakhand', 'Pithoragarh', FALSE),
    ('Uttarakhand', 'Rudraprayag', FALSE),
    ('Uttarakhand', 'Tehri Garhwal', FALSE),
    ('Uttarakhand', 'Udham Singh Nagar', FALSE),
    ('Uttarakhand', 'Uttarkashi', FALSE),
    ('West Bengal', 'Alipurduar', FALSE),
    ('West Bengal', 'Bankura', FALSE),
    ('West Bengal', 'Birbhum', FALSE),
    ('West Bengal', 'Cooch Behar', FALSE),
    ('West Bengal', 'Dakshin Dinajpur', FALSE),
    ('West Bengal', 'Darjeeling', FALSE),
    ('West Bengal', 'Hooghly', FALSE),
    ('West Bengal', 'Howrah', FALSE),
    ('West Bengal', 'Jalpaiguri', FALSE),
    ('West Bengal', 'Jhargram', FALSE),
    ('West Bengal', 'Kalimpong', FALSE),
    ('West Bengal', 'Kolkata', FALSE),
    ('West Bengal', 'Malda', FALSE),
    ('West Bengal', 'Murshidabad', FALSE),
    ('West Bengal', 'Nadia', FALSE),
    ('West Bengal', 'North 24 Parganas', FALSE),
    ('West Bengal', 'Paschim Bardhaman', FALSE),
    ('West Bengal', 'Paschim Medinipur', FALSE),
    ('West Bengal', 'Purba Bardhaman', FALSE),
    ('West Bengal', 'Purba Medinipur', FALSE),
    ('West Bengal', 'Purulia', FALSE),
    ('West Bengal', 'South 24 Parganas', FALSE),
    ('West Bengal', 'Uttar Dinajpur', FALSE),
    ('Andaman and Nicobar Islands', 'Nicobar', TRUE),
    ('Andaman and Nicobar Islands', 'North and Middle Andaman', TRUE),
    ('Andaman and Nicobar Islands', 'South Andaman', TRUE),
    ('Chandigarh', 'Chandigarh', TRUE),
    ('Dadra and Nagar Haveli and Daman and Diu', 'Dadra and Nagar Haveli', TRUE),
    ('Dadra and Nagar Haveli and Daman and Diu', 'Daman', TRUE),
    ('Dadra and Nagar Haveli and Daman and Diu', 'Diu', TRUE),
    ('Delhi', 'Central Delhi', TRUE),
    ('Delhi', 'East Delhi', TRUE),
    ('Delhi', 'New Delhi', TRUE),
    ('Delhi', 'North Delhi', TRUE),
    ('Delhi', 'North East Delhi', TRUE),
    ('Delhi', 'North West Delhi', TRUE),
    ('Delhi', 'Shahdara', TRUE),
    ('Delhi', 'South Delhi', TRUE),
    ('Delhi', 'South East Delhi', TRUE),
    ('Delhi', 'South West Delhi', TRUE),
    ('Delhi', 'West Delhi', TRUE),
    ('Jammu and Kashmir', 'Anantnag', TRUE),
    ('Jammu and Kashmir', 'Bandipora', TRUE),
    ('Jammu and Kashmir', 'Baramulla', TRUE),
    ('Jammu and Kashmir', 'Budgam', TRUE),
    ('Jammu and Kashmir', 'Doda', TRUE),
    ('Jammu and Kashmir', 'Ganderbal', TRUE),
    ('Jammu and Kashmir', 'Jammu', TRUE),
    ('Jammu and Kashmir', 'Kathua', TRUE),
    ('Jammu and Kashmir', 'Kishtwar', TRUE),
    ('Jammu and Kashmir', 'Kulgam', TRUE),
    ('Jammu and Kashmir', 'Kupwara', TRUE),
    ('Jammu and Kashmir', 'Poonch', TRUE),
    ('Jammu and Kashmir', 'Pulwama', TRUE),
    ('Jammu and Kashmir', 'Rajouri', TRUE),
    ('Jammu and Kashmir', 'Ramban', TRUE),
    ('Jammu and Kashmir', 'Reasi', TRUE),
    ('Jammu and Kashmir', 'Samba', TRUE),
    ('Jammu and Kashmir', 'Shopian', TRUE),
    ('Jammu and Kashmir', 'Srinagar', TRUE),
    ('Jammu and Kashmir', 'Udhampur', TRUE),
    ('Ladakh', 'Kargil', TRUE),
    ('Ladakh', 'Leh', TRUE),
    ('Lakshadweep', 'Lakshadweep', TRUE),
    ('Puducherry', 'Karaikal', TRUE),
    ('Puducherry', 'Mahe', TRUE),
    ('Puducherry', 'Puducherry', TRUE),
    ('Puducherry', 'Yanam', TRUE)
ON CONFLICT (state, district) DO UPDATE SET is_ut = EXCLUDED.is_ut;

-- ============================================================================
-- 2. LEADS TABLE + AUTO LEAD CODE + MONOPOLY RESERVATION GUARD
-- ============================================================================

CREATE SEQUENCE IF NOT EXISTS public.lead_code_seq START 1;

CREATE TABLE IF NOT EXISTS public.leads (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lead_code TEXT UNIQUE NOT NULL,
    firm_name TEXT NOT NULL,
    contact_person TEXT NOT NULL,
    phone_normalized TEXT NOT NULL,
    alternate_phone TEXT,
    whatsapp_number TEXT,
    email TEXT,
    state TEXT NOT NULL,
    district TEXT NOT NULL,
    city_town TEXT,
    source TEXT NOT NULL
        CHECK (source IN ('Meta Ads', 'IndiaMART', 'PharmaHopers', 'TradeIndia', 'Website', 'Referral', 'Walk-In / Direct', 'Bulk CSV')),
    campaign_name TEXT,
    business_profile TEXT NOT NULL DEFAULT 'Existing Pharma Distributor'
        CHECK (business_profile IN ('Existing Pharma Distributor', 'Retail Chemist Upgrading', 'Experienced MR Starting PCD', 'Hospital Supplier', 'Other')),
    license_readiness TEXT NOT NULL DEFAULT 'Applied / Under Process'
        CHECK (license_readiness IN ('Verified 20B/21B + GST', 'Applied / Under Process', 'Third-Party Billing Tie-Up')),
    gstin TEXT,
    dl_20b_number TEXT,
    dl_20b_expiry DATE,
    dl_21b_number TEXT,
    dl_21b_expiry DATE,
    expected_first_order_value NUMERIC(14,2) NOT NULL DEFAULT 0,
    interested_segments TEXT[] NOT NULL DEFAULT '{}',
    stage TEXT NOT NULL DEFAULT 'New'
        CHECK (stage IN ('New', 'Qualified', 'Price List / Sample Kit Sent', 'Pitching & Negotiation', 'Monopoly Reserved', 'Converted', 'Lost')),
    lost_reason TEXT
        CHECK (lost_reason IS NULL OR lost_reason IN ('District Locked', 'Price / Margin Mismatch', 'No Drug License', 'Competitor Chosen', 'Unresponsive', 'Other')),
    assigned_to TEXT NOT NULL DEFAULT 'Sneha M.',
    assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    first_contacted_at TIMESTAMPTZ,
    next_followup_at TIMESTAMPTZ,
    sla_breached BOOLEAN NOT NULL DEFAULT FALSE,
    territory_lock_type TEXT
        CHECK (territory_lock_type IS NULL OR territory_lock_type IN ('Monopoly', 'Non-Monopoly')),
    monopoly_reserved_until TIMESTAMPTZ,
    converted_client_id UUID REFERENCES public.customers(id) ON DELETE SET NULL,
    converted_at TIMESTAMPTZ,
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_leads_phone_normalized ON public.leads (phone_normalized);
CREATE INDEX IF NOT EXISTS idx_leads_stage ON public.leads (stage);
CREATE INDEX IF NOT EXISTS idx_leads_assigned_to ON public.leads (assigned_to);
CREATE INDEX IF NOT EXISTS idx_leads_state_district ON public.leads (LOWER(TRIM(state)), public.normalize_district_key(district));
CREATE INDEX IF NOT EXISTS idx_leads_is_demo ON public.leads (is_demo);
CREATE INDEX IF NOT EXISTS idx_leads_gstin ON public.leads (UPPER(TRIM(gstin))) WHERE gstin IS NOT NULL AND TRIM(gstin) <> '';

-- Partial unique index: at most ONE active Monopoly Reserved hold per (state, district, is_demo)
CREATE UNIQUE INDEX IF NOT EXISTS idx_leads_active_monopoly_reservation
    ON public.leads (LOWER(TRIM(state)), public.normalize_district_key(district), is_demo)
    WHERE stage = 'Monopoly Reserved';

-- Auto-format lead_code, normalize phone/GSTIN, and enforce updated_at
CREATE OR REPLACE FUNCTION public.leads_before_write()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    v_seq BIGINT;
    v_conflict_client TEXT;
    v_conflict_lead TEXT;
BEGIN
    IF TG_OP = 'INSERT' THEN
        IF NEW.lead_code IS NULL OR TRIM(NEW.lead_code) = '' THEN
            v_seq := NEXTVAL('public.lead_code_seq');
            NEW.lead_code := FORMAT('LD-%s-%s', TO_CHAR(NOW(), 'YYYY'), LPAD(v_seq::TEXT, 4, '0'));
        END IF;
        IF NEW.next_followup_at IS NULL AND NEW.stage = 'New' THEN
            NEW.next_followup_at := COALESCE(NEW.created_at, NOW()) + INTERVAL '15 minutes';
        END IF;
    END IF;

    NEW.phone_normalized := public.normalize_indian_phone(NEW.phone_normalized);
    IF NEW.alternate_phone IS NOT NULL AND TRIM(NEW.alternate_phone) <> '' THEN
        NEW.alternate_phone := public.normalize_indian_phone(NEW.alternate_phone);
    END IF;
    IF NEW.whatsapp_number IS NOT NULL AND TRIM(NEW.whatsapp_number) <> '' THEN
        NEW.whatsapp_number := public.normalize_indian_phone(NEW.whatsapp_number);
    END IF;
    IF NEW.gstin IS NOT NULL THEN
        NEW.gstin := NULLIF(UPPER(TRIM(NEW.gstin)), '');
    END IF;

    NEW.updated_at := NOW();

    -- Compute SLA breach automatically if past 15-min window and never contacted
    IF NEW.first_contacted_at IS NULL AND NEW.stage = 'New' AND NEW.next_followup_at IS NOT NULL AND NOW() > NEW.next_followup_at THEN
        NEW.sla_breached := TRUE;
    ELSIF NEW.first_contacted_at IS NOT NULL THEN
        IF NEW.first_contacted_at > (COALESCE(NEW.created_at, NOW()) + INTERVAL '15 minutes') THEN
            NEW.sla_breached := COALESCE(NEW.sla_breached, TRUE);
        ELSE
            NEW.sla_breached := FALSE;
        END IF;
    END IF;

    -- Monopoly reservation guard
    IF NEW.stage = 'Monopoly Reserved' THEN
        IF NEW.monopoly_reserved_until IS NULL THEN
            NEW.monopoly_reserved_until := NOW() + INTERVAL '72 hours';
        END IF;
        NEW.territory_lock_type := 'Monopoly';

        -- Release any stale expired reservations in the same district so partial unique index stays clean
        UPDATE public.leads
           SET stage = 'Pitching & Negotiation',
               monopoly_reserved_until = NULL,
               updated_at = NOW()
         WHERE id <> NEW.id
           AND is_demo = NEW.is_demo
           AND stage = 'Monopoly Reserved'
           AND monopoly_reserved_until IS NOT NULL
           AND monopoly_reserved_until <= NOW()
           AND LOWER(TRIM(state)) = LOWER(TRIM(NEW.state))
           AND public.normalize_district_key(district) = public.normalize_district_key(NEW.district);

        -- Check live Monopoly Client conflict (for live leads)
        IF NEW.is_demo = FALSE THEN
            SELECT COALESCE(c.firm_name, c.name)
              INTO v_conflict_client
              FROM public.customers c
             WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
               AND c.monopoly_status = 'Monopoly'
               AND LOWER(TRIM(c.state)) = LOWER(TRIM(NEW.state))
               AND public.normalize_district_key(c.district) = public.normalize_district_key(NEW.district)
             LIMIT 1;

            IF v_conflict_client IS NULL THEN
                SELECT COALESCE(c.firm_name, c.name)
                  INTO v_conflict_client
                  FROM public.customer_territories ct
                  JOIN public.customers c ON c.id = ct.customer_id
                 WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
                   AND ct.monopoly_status = 'Monopoly'
                   AND LOWER(TRIM(ct.state)) = LOWER(TRIM(NEW.state))
                   AND public.normalize_district_key(ct.district) = public.normalize_district_key(NEW.district)
                 LIMIT 1;
            END IF;

            IF v_conflict_client IS NOT NULL THEN
                RAISE EXCEPTION 'District locked: % already holds active Monopoly rights in %, %',
                    v_conflict_client, NEW.district, NEW.state;
            END IF;
        END IF;

        -- Check active Lead reservation conflict
        SELECT l.firm_name
          INTO v_conflict_lead
          FROM public.leads l
         WHERE l.id <> NEW.id
           AND l.is_demo = NEW.is_demo
           AND l.stage = 'Monopoly Reserved'
           AND COALESCE(l.monopoly_reserved_until, NOW() + INTERVAL '1 hour') > NOW()
           AND LOWER(TRIM(l.state)) = LOWER(TRIM(NEW.state))
           AND public.normalize_district_key(l.district) = public.normalize_district_key(NEW.district)
         LIMIT 1;

        IF v_conflict_lead IS NOT NULL THEN
            RAISE EXCEPTION 'Monopoly already reserved by lead % in %, %',
                v_conflict_lead, NEW.district, NEW.state;
        END IF;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_leads_before_write ON public.leads;
CREATE TRIGGER trg_leads_before_write
    BEFORE INSERT OR UPDATE ON public.leads
    FOR EACH ROW
    EXECUTE FUNCTION public.leads_before_write();

-- ============================================================================
-- 3. LEAD ACTIVITIES & SAMPLE DISPATCHES TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.lead_activities (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
    activity_type TEXT NOT NULL
        CHECK (activity_type IN ('Call', 'WhatsApp Pitch', 'Price List Shared', 'Sample Kit Dispatched', 'Monopoly Reserved', 'Stage Change', 'Note')),
    outcome TEXT,
    notes TEXT,
    performed_by TEXT NOT NULL DEFAULT 'Sales Team',
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_activities_lead ON public.lead_activities (lead_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.lead_sample_dispatches (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    lead_id UUID NOT NULL REFERENCES public.leads(id) ON DELETE CASCADE,
    kit_type TEXT NOT NULL
        CHECK (kit_type IN ('Product Catalogue & Price List', 'Visual Aid + Product Samples', 'Complete PCD Starter Kit')),
    courier_partner TEXT NOT NULL,
    awb_number TEXT,
    dispatch_date DATE NOT NULL DEFAULT CURRENT_DATE,
    delivery_status TEXT NOT NULL DEFAULT 'Packed'
        CHECK (delivery_status IN ('Packed', 'In Transit', 'Delivered', 'RTO')),
    is_demo BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lead_sample_dispatches_lead ON public.lead_sample_dispatches (lead_id, created_at DESC);

-- ============================================================================
-- 4. LIVE DISTRICT AVAILABILITY VIEW (`v_district_availability`) + RPC
-- ============================================================================

CREATE OR REPLACE VIEW public.v_district_availability AS
WITH client_allocs AS (
    SELECT
        LOWER(TRIM(c.state)) AS state_key,
        public.normalize_district_key(c.district) AS district_key,
        c.id AS client_id,
        COALESCE(c.firm_name, c.name) AS client_name,
        COALESCE(c.monopoly_status, 'Non-Monopoly') AS monopoly_status
    FROM public.customers c
    WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
      AND COALESCE(TRIM(c.state), '') <> ''
      AND COALESCE(TRIM(c.district), '') <> ''
    UNION
    SELECT
        LOWER(TRIM(ct.state)) AS state_key,
        public.normalize_district_key(ct.district) AS district_key,
        c.id AS client_id,
        COALESCE(c.firm_name, c.name) AS client_name,
        COALESCE(ct.monopoly_status, 'Non-Monopoly') AS monopoly_status
    FROM public.customer_territories ct
    JOIN public.customers c ON c.id = ct.customer_id
    WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
      AND COALESCE(TRIM(ct.state), '') <> ''
      AND COALESCE(TRIM(ct.district), '') <> ''
),
client_monopoly AS (
    SELECT DISTINCT ON (state_key, district_key)
        state_key,
        district_key,
        client_name
    FROM client_allocs
    WHERE monopoly_status = 'Monopoly'
    ORDER BY state_key, district_key, client_name
),
client_non_monopoly AS (
    SELECT
        state_key,
        district_key,
        COUNT(DISTINCT client_id)::INTEGER AS non_monopoly_count
    FROM client_allocs
    WHERE monopoly_status <> 'Monopoly'
    GROUP BY state_key, district_key
),
lead_holds AS (
    SELECT DISTINCT ON (LOWER(TRIM(l.state)), public.normalize_district_key(l.district))
        LOWER(TRIM(l.state)) AS state_key,
        public.normalize_district_key(l.district) AS district_key,
        l.firm_name,
        l.assigned_to,
        l.monopoly_reserved_until
    FROM public.leads l
    WHERE l.is_demo = FALSE
      AND l.stage = 'Monopoly Reserved'
      AND l.monopoly_reserved_until IS NOT NULL
      AND l.monopoly_reserved_until > NOW()
    ORDER BY LOWER(TRIM(l.state)), public.normalize_district_key(l.district), l.monopoly_reserved_until DESC
)
SELECT
    md.state,
    md.district,
    md.is_ut,
    CASE
        WHEN cm.client_name IS NOT NULL THEN 'Locked'
        WHEN lh.firm_name IS NOT NULL THEN 'Monopoly Reserved'
        WHEN COALESCE(cnm.non_monopoly_count, 0) > 0 THEN 'Non-Monopoly Open'
        ELSE 'Vacant - Monopoly Available'
    END AS availability_status,
    COALESCE(cm.client_name, lh.firm_name) AS locked_by_name,
    CASE
        WHEN cm.client_name IS NOT NULL THEN 'Client'
        WHEN lh.firm_name IS NOT NULL THEN 'Lead'
        ELSE NULL
    END AS entity_type,
    lh.assigned_to,
    lh.monopoly_reserved_until AS reserved_until,
    COALESCE(cnm.non_monopoly_count, 0) AS non_monopoly_count
FROM public.master_districts md
LEFT JOIN client_monopoly cm
    ON cm.state_key = LOWER(TRIM(md.state))
   AND cm.district_key = public.normalize_district_key(md.district)
LEFT JOIN client_non_monopoly cnm
    ON cnm.state_key = LOWER(TRIM(md.state))
   AND cnm.district_key = public.normalize_district_key(md.district)
LEFT JOIN lead_holds lh
    ON lh.state_key = LOWER(TRIM(md.state))
   AND lh.district_key = public.normalize_district_key(md.district);

-- Parameterized availability lookup supporting Demo Sandbox isolation
CREATE OR REPLACE FUNCTION public.get_district_availability(
    p_state TEXT,
    p_district TEXT,
    p_is_demo BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_state_key TEXT := LOWER(TRIM(COALESCE(p_state, '')));
    v_dist_key TEXT := public.normalize_district_key(p_district);
    v_client_name TEXT;
    v_non_mono_count INTEGER := 0;
    v_lead RECORD;
BEGIN
    IF v_state_key = '' OR v_dist_key = '' THEN
        RETURN jsonb_build_object(
            'state', p_state,
            'district', p_district,
            'availability_status', 'Vacant - Monopoly Available',
            'locked_by_name', NULL,
            'entity_type', NULL,
            'assigned_to', NULL,
            'reserved_until', NULL,
            'non_monopoly_count', 0
        );
    END IF;

    IF NOT COALESCE(p_is_demo, FALSE) THEN
        SELECT COALESCE(c.firm_name, c.name)
          INTO v_client_name
          FROM public.customers c
         WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
           AND c.monopoly_status = 'Monopoly'
           AND LOWER(TRIM(c.state)) = v_state_key
           AND public.normalize_district_key(c.district) = v_dist_key
         LIMIT 1;

        IF v_client_name IS NULL THEN
            SELECT COALESCE(c.firm_name, c.name)
              INTO v_client_name
              FROM public.customer_territories ct
              JOIN public.customers c ON c.id = ct.customer_id
             WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
               AND ct.monopoly_status = 'Monopoly'
               AND LOWER(TRIM(ct.state)) = v_state_key
               AND public.normalize_district_key(ct.district) = v_dist_key
             LIMIT 1;
        END IF;

        IF v_client_name IS NOT NULL THEN
            RETURN jsonb_build_object(
                'state', p_state,
                'district', p_district,
                'availability_status', 'Locked',
                'locked_by_name', v_client_name,
                'entity_type', 'Client',
                'assigned_to', NULL,
                'reserved_until', NULL,
                'non_monopoly_count', 0
            );
        END IF;
    END IF;

    SELECT l.firm_name, l.assigned_to, l.monopoly_reserved_until
      INTO v_lead
      FROM public.leads l
     WHERE l.is_demo = COALESCE(p_is_demo, FALSE)
       AND l.stage = 'Monopoly Reserved'
       AND l.monopoly_reserved_until > NOW()
       AND LOWER(TRIM(l.state)) = v_state_key
       AND public.normalize_district_key(l.district) = v_dist_key
     ORDER BY l.monopoly_reserved_until DESC
     LIMIT 1;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'state', p_state,
            'district', p_district,
            'availability_status', 'Monopoly Reserved',
            'locked_by_name', v_lead.firm_name,
            'entity_type', 'Lead',
            'assigned_to', v_lead.assigned_to,
            'reserved_until', v_lead.monopoly_reserved_until,
            'non_monopoly_count', 0
        );
    END IF;

    IF NOT COALESCE(p_is_demo, FALSE) THEN
        SELECT COUNT(DISTINCT id)::INTEGER
          INTO v_non_mono_count
          FROM (
              SELECT c.id
                FROM public.customers c
               WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
                 AND COALESCE(c.monopoly_status, 'Non-Monopoly') <> 'Monopoly'
                 AND LOWER(TRIM(c.state)) = v_state_key
                 AND public.normalize_district_key(c.district) = v_dist_key
              UNION
              SELECT ct.customer_id AS id
                FROM public.customer_territories ct
                JOIN public.customers c ON c.id = ct.customer_id
               WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
                 AND COALESCE(ct.monopoly_status, 'Non-Monopoly') <> 'Monopoly'
                 AND LOWER(TRIM(ct.state)) = v_state_key
                 AND public.normalize_district_key(ct.district) = v_dist_key
          ) s;
    END IF;

    IF v_non_mono_count > 0 THEN
        RETURN jsonb_build_object(
            'state', p_state,
            'district', p_district,
            'availability_status', 'Non-Monopoly Open',
            'locked_by_name', NULL,
            'entity_type', NULL,
            'assigned_to', NULL,
            'reserved_until', NULL,
            'non_monopoly_count', v_non_mono_count
        );
    END IF;

    RETURN jsonb_build_object(
        'state', p_state,
        'district', p_district,
        'availability_status', 'Vacant - Monopoly Available',
        'locked_by_name', NULL,
        'entity_type', NULL,
        'assigned_to', NULL,
        'reserved_until', NULL,
        'non_monopoly_count', 0
    );
END;
$$;

-- ============================================================================
-- 5. CROSS-TABLE DEDUPLICATION RPC (`check_lead_duplicate`)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.check_lead_duplicate(
    p_phone TEXT,
    p_gstin TEXT DEFAULT NULL,
    p_is_demo BOOLEAN DEFAULT FALSE
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_phone TEXT := public.normalize_indian_phone(p_phone);
    v_gstin TEXT := UPPER(TRIM(COALESCE(p_gstin, '')));
    v_client RECORD;
    v_lead RECORD;
BEGIN
    IF LENGTH(v_phone) < 10 AND v_gstin = '' THEN
        RETURN jsonb_build_object('match_type', 'NONE');
    END IF;

    -- 1. Check active live Clients (`public.customers`) FIRST when not in demo-only isolation
    IF NOT COALESCE(p_is_demo, FALSE) THEN
        SELECT
            c.id,
            COALESCE(c.firm_name, c.name) AS name,
            COALESCE(c.tier, 'Active') AS status,
            c.district,
            c.state
          INTO v_client
          FROM public.customers c
         WHERE (
                LENGTH(v_phone) = 10
                AND (
                    public.normalize_indian_phone(c.contact) = v_phone
                    OR public.normalize_indian_phone(c.alternate_contact) = v_phone
                )
            )
            OR (
                v_gstin <> ''
                AND UPPER(TRIM(COALESCE(c.gstin, ''))) = v_gstin
            )
         LIMIT 1;

        IF FOUND THEN
            RETURN jsonb_build_object(
                'match_type', 'CLIENT',
                'id', v_client.id,
                'name', v_client.name,
                'status', v_client.status,
                'district', v_client.district,
                'state', v_client.state
            );
        END IF;
    END IF;

    -- 2. Check existing Leads table scoped by is_demo
    SELECT
        l.id,
        l.lead_code,
        l.firm_name,
        l.stage,
        l.assigned_to,
        l.district,
        l.state
      INTO v_lead
      FROM public.leads l
     WHERE l.is_demo = COALESCE(p_is_demo, FALSE)
       AND (
            (
                LENGTH(v_phone) = 10
                AND (
                    l.phone_normalized = v_phone
                    OR public.normalize_indian_phone(l.alternate_phone) = v_phone
                    OR public.normalize_indian_phone(l.whatsapp_number) = v_phone
                )
            )
            OR (
                v_gstin <> ''
                AND UPPER(TRIM(COALESCE(l.gstin, ''))) = v_gstin
            )
       )
     ORDER BY l.created_at DESC
     LIMIT 1;

    IF FOUND THEN
        RETURN jsonb_build_object(
            'match_type', 'LEAD',
            'id', v_lead.id,
            'lead_code', v_lead.lead_code,
            'firm_name', v_lead.firm_name,
            'stage', v_lead.stage,
            'assigned_to', v_lead.assigned_to,
            'district', v_lead.district,
            'state', v_lead.state
        );
    END IF;

    RETURN jsonb_build_object('match_type', 'NONE');
END;
$$;

-- ============================================================================
-- 6. ATOMIC CONVERT & ONBOARD RPC (`convert_lead_to_client`)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.convert_lead_to_client(
    p_lead_id UUID,
    p_gstin TEXT,
    p_dl_20b_number TEXT,
    p_dl_20b_expiry DATE,
    p_dl_21b_number TEXT,
    p_dl_21b_expiry DATE,
    p_state TEXT,
    p_district TEXT,
    p_territory_lock_type TEXT,
    p_credit_limit NUMERIC DEFAULT 300000,
    p_credit_days INTEGER DEFAULT 30,
    p_payment_terms TEXT DEFAULT 'NEFT',
    p_admin_override BOOLEAN DEFAULT FALSE,
    p_actor_email TEXT DEFAULT NULL,
    p_actor_name TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_lead public.leads%ROWTYPE;
    v_gstin TEXT := UPPER(TRIM(COALESCE(p_gstin, '')));
    v_dl20b TEXT := TRIM(COALESCE(p_dl_20b_number, ''));
    v_dl21b TEXT := TRIM(COALESCE(p_dl_21b_number, ''));
    v_state TEXT := TRIM(COALESCE(p_state, ''));
    v_district TEXT := TRIM(COALESCE(p_district, ''));
    v_lock_type TEXT := CASE WHEN LOWER(TRIM(COALESCE(p_territory_lock_type, ''))) = 'monopoly' THEN 'Monopoly' ELSE 'Non-Monopoly' END;
    v_is_super_admin BOOLEAN := FALSE;
    v_conflict_client TEXT;
    v_new_client_id UUID;
    v_tags TEXT[];
    v_act RECORD;
    v_actor_email TEXT;
    v_actor_name TEXT;
    v_dl_earliest DATE;
BEGIN
    SELECT * INTO v_lead
      FROM public.leads
     WHERE id = p_lead_id
     FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Lead % not found', p_lead_id;
    END IF;

    IF v_lead.stage = 'Converted' THEN
        RAISE EXCEPTION 'Lead % is already converted to client %', v_lead.lead_code, v_lead.converted_client_id;
    END IF;

    IF v_state = '' OR v_district = '' THEN
        RAISE EXCEPTION 'State and District are mandatory to convert a franchise partner';
    END IF;

    -- Verify Super Admin status if admin_override is requested
    SELECT EXISTS (
        SELECT 1 FROM public.user_roles ur
         WHERE ur.user_id = auth.uid()
           AND (ur.enterprise_role = 'super_admin' OR ur.role = 'admin')
    ) INTO v_is_super_admin;

    IF NOT COALESCE(p_admin_override, FALSE) THEN
        IF v_gstin !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' THEN
            RAISE EXCEPTION 'Valid 15-character GSTIN is required before onboarding (got: %)', COALESCE(NULLIF(v_gstin, ''), 'empty');
        END IF;
        IF v_dl20b = '' OR v_dl21b = '' THEN
            RAISE EXCEPTION 'Both Drug License Form 20B and Form 21B numbers are required';
        END IF;
    ELSIF NOT v_is_super_admin THEN
        RAISE EXCEPTION 'Only Super Admin can override statutory GSTIN/DL compliance gates';
    END IF;

    -- Territory Monopoly conflict guard against active clients
    IF v_lock_type = 'Monopoly' THEN
        SELECT COALESCE(c.firm_name, c.name)
          INTO v_conflict_client
          FROM public.customers c
         WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
           AND c.monopoly_status = 'Monopoly'
           AND LOWER(TRIM(c.state)) = LOWER(v_state)
           AND public.normalize_district_key(c.district) = public.normalize_district_key(v_district)
         LIMIT 1;

        IF v_conflict_client IS NULL THEN
            SELECT COALESCE(c.firm_name, c.name)
              INTO v_conflict_client
              FROM public.customer_territories ct
              JOIN public.customers c ON c.id = ct.customer_id
             WHERE COALESCE(c.tier, 'Bronze') <> 'Dead'
               AND ct.monopoly_status = 'Monopoly'
               AND LOWER(TRIM(ct.state)) = LOWER(v_state)
               AND public.normalize_district_key(ct.district) = public.normalize_district_key(v_district)
             LIMIT 1;
        END IF;

        IF v_conflict_client IS NOT NULL THEN
            RAISE EXCEPTION 'Territory conflict: % already holds active Monopoly rights in %, %',
                v_conflict_client, v_district, v_state;
        END IF;
    END IF;

    v_tags := ARRAY[
        FORMAT('Owner:%s', COALESCE(NULLIF(TRIM(v_lead.assigned_to), ''), 'Sneha M.')),
        FORMAT('CreditLimit:%s', COALESCE(p_credit_limit, 300000)),
        FORMAT('CreditDays:%s', COALESCE(p_credit_days, 30)),
        FORMAT('Source:%s', v_lead.source),
        FORMAT('LeadCode:%s', v_lead.lead_code)
    ];

    IF v_dl20b <> '' THEN
        v_tags := ARRAY_APPEND(v_tags, FORMAT('DL20BNo:%s', v_dl20b));
    END IF;
    IF v_dl21b <> '' THEN
        v_tags := ARRAY_APPEND(v_tags, FORMAT('DL21BNo:%s', v_dl21b));
    END IF;
    IF v_gstin <> '' THEN
        v_tags := ARRAY_APPEND(v_tags, FORMAT('GSTIN:%s', v_gstin));
    END IF;
    IF COALESCE(ARRAY_LENGTH(v_lead.interested_segments, 1), 0) > 0 THEN
        v_tags := v_tags || v_lead.interested_segments;
    END IF;

    v_dl_earliest := COALESCE(LEAST(p_dl_20b_expiry, p_dl_21b_expiry), p_dl_20b_expiry, p_dl_21b_expiry);

    INSERT INTO public.customers (
        name,
        firm_name,
        person_name,
        email,
        contact,
        alternate_contact,
        avatar,
        tier,
        monopoly_status,
        state,
        district,
        city,
        gstin,
        dl_expiry_date,
        dl_20b_expiry,
        dl_21b_expiry,
        agreement_signed,
        agreement_status,
        covered_divisions,
        monthly_potential,
        preferred_payment_mode,
        sales_this_month,
        avg_6_mo_sales,
        outstanding_balance,
        days_since_last_order,
        tags,
        last_updated
    ) VALUES (
        v_lead.firm_name,
        v_lead.firm_name,
        v_lead.contact_person,
        v_lead.email,
        v_lead.phone_normalized,
        v_lead.alternate_phone,
        FORMAT('https://i.pravatar.cc/150?u=%s', v_lead.id),
        'Bronze',
        v_lock_type,
        v_state,
        v_district,
        v_lead.city_town,
        NULLIF(v_gstin, ''),
        v_dl_earliest,
        p_dl_20b_expiry,
        p_dl_21b_expiry,
        TRUE,
        'Signed',
        COALESCE(v_lead.interested_segments, '{}'),
        COALESCE(v_lead.expected_first_order_value, 0),
        COALESCE(NULLIF(TRIM(p_payment_terms), ''), 'NEFT'),
        0,
        0,
        0,
        0,
        v_tags,
        NOW()
    )
    RETURNING id INTO v_new_client_id;

    -- Create primary territory entry in customer_territories
    INSERT INTO public.customer_territories (customer_id, state, district, monopoly_status)
    VALUES (v_new_client_id, v_state, v_district, v_lock_type);

    -- Copy pre-conversion lead_activities into client remarks timeline
    FOR v_act IN
        SELECT activity_type, outcome, notes, performed_by, created_at
          FROM public.lead_activities
         WHERE lead_id = p_lead_id
         ORDER BY created_at ASC
    LOOP
        INSERT INTO public.remarks (customer_id, remark, "user", timestamp, sentiment)
        VALUES (
            v_new_client_id,
            FORMAT('[Pre-Conversion %s%s] %s',
                v_act.activity_type,
                CASE WHEN v_act.outcome IS NOT NULL THEN ' · ' || v_act.outcome ELSE '' END,
                COALESCE(v_act.notes, 'Touchpoint logged prior to onboarding')
            ),
            COALESCE(v_act.performed_by, v_lead.assigned_to),
            v_act.created_at,
            'Positive'
        );
    END LOOP;

    -- Log conversion summary remark
    INSERT INTO public.remarks (customer_id, remark, "user", timestamp, sentiment)
    VALUES (
        v_new_client_id,
        FORMAT('Promoted from Lead %s (%s) with %s rights in %s, %s. Opening Credit Limit: ₹%s (%sd %s).',
            v_lead.lead_code,
            v_lead.source,
            v_lock_type,
            v_district,
            v_state,
            TO_CHAR(COALESCE(p_credit_limit, 300000), 'FM99,99,99,990'),
            COALESCE(p_credit_days, 30),
            COALESCE(p_payment_terms, 'NEFT')
        ),
        COALESCE(NULLIF(TRIM(p_actor_name), ''), v_lead.assigned_to),
        NOW(),
        'Positive'
    );

    -- Update Lead record as Converted & read-only
    UPDATE public.leads
       SET stage = 'Converted',
           converted_client_id = v_new_client_id,
           converted_at = NOW(),
           territory_lock_type = v_lock_type,
           state = v_state,
           district = v_district,
           gstin = COALESCE(NULLIF(v_gstin, ''), gstin),
           dl_20b_number = COALESCE(NULLIF(v_dl20b, ''), dl_20b_number),
           dl_20b_expiry = COALESCE(p_dl_20b_expiry, dl_20b_expiry),
           dl_21b_number = COALESCE(NULLIF(v_dl21b, ''), dl_21b_number),
           dl_21b_expiry = COALESCE(p_dl_21b_expiry, dl_21b_expiry),
           license_readiness = CASE WHEN v_gstin <> '' AND v_dl20b <> '' AND v_dl21b <> '' THEN 'Verified 20B/21B + GST' ELSE license_readiness END,
           monopoly_reserved_until = NULL,
           updated_at = NOW()
     WHERE id = p_lead_id;

    -- Append conversion activity
    INSERT INTO public.lead_activities (lead_id, activity_type, outcome, notes, performed_by, is_demo)
    VALUES (
        p_lead_id,
        'Stage Change',
        'Converted',
        FORMAT('Converted to Franchise Partner (%s) in %s, %s.', v_lock_type, v_district, v_state),
        COALESCE(NULLIF(TRIM(p_actor_name), ''), v_lead.assigned_to),
        v_lead.is_demo
    );

    -- Resolve actor info for immutable audit log
    SELECT COALESCE(NULLIF(TRIM(p_actor_email), ''), ur.email, 'system@madroscpharma.in'),
           COALESCE(NULLIF(TRIM(p_actor_name), ''), ur.name, v_lead.assigned_to)
      INTO v_actor_email, v_actor_name
      FROM public.user_roles ur
     WHERE ur.user_id = auth.uid()
     LIMIT 1;

    v_actor_email := COALESCE(v_actor_email, COALESCE(NULLIF(TRIM(p_actor_email), ''), 'system@madroscpharma.in'));
    v_actor_name := COALESCE(v_actor_name, COALESCE(NULLIF(TRIM(p_actor_name), ''), v_lead.assigned_to));

    INSERT INTO public.admin_audit_logs (
        actor_email,
        actor_name,
        action_category,
        action_title,
        target_record,
        details,
        severity
    ) VALUES (
        v_actor_email,
        v_actor_name,
        'Monopoly Territory',
        FORMAT('Lead Converted & Onboarded (%s)', v_lock_type),
        FORMAT('%s (%s)', v_lead.firm_name, v_lead.lead_code),
        FORMAT('Promoted lead %s to client %s in %s, %s with %s territory lock and ₹%s credit limit.%s',
            v_lead.lead_code,
            v_new_client_id,
            v_district,
            v_state,
            v_lock_type,
            TO_CHAR(COALESCE(p_credit_limit, 300000), 'FM99,99,99,990'),
            CASE WHEN p_admin_override THEN ' [Super Admin Compliance Override]' ELSE '' END
        ),
        CASE WHEN p_admin_override THEN 'warning' ELSE 'info' END
    );

    RETURN jsonb_build_object(
        'success', TRUE,
        'lead_id', p_lead_id,
        'client_id', v_new_client_id,
        'firm_name', v_lead.firm_name,
        'state', v_state,
        'district', v_district,
        'territory_lock_type', v_lock_type
    );
END;
$$;

-- ============================================================================
-- 7. ROW LEVEL SECURITY (MIRRORING PHASE 1 RBAC)
-- ============================================================================

CREATE OR REPLACE FUNCTION public.current_pharma_role()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_role TEXT;
    v_legacy TEXT;
BEGIN
    SELECT ur.enterprise_role, ur.role::text
      INTO v_role, v_legacy
      FROM public.user_roles ur
     WHERE ur.user_id = auth.uid()
     LIMIT 1;

    IF v_legacy = 'admin' OR v_role = 'super_admin' THEN
        RETURN 'super_admin';
    END IF;
    RETURN COALESCE(v_role, 'inside_sales_executive');
END;
$$;

CREATE OR REPLACE FUNCTION public.current_exec_name()
RETURNS TEXT
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_name TEXT;
BEGIN
    SELECT COALESCE(NULLIF(TRIM(ur.name), ''), SPLIT_PART(ur.email, '@', 1))
      INTO v_name
      FROM public.user_roles ur
     WHERE ur.user_id = auth.uid()
     LIMIT 1;
    RETURN COALESCE(v_name, '');
END;
$$;

ALTER TABLE public.leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_activities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lead_sample_dispatches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "leads_rbac_select" ON public.leads;
CREATE POLICY "leads_rbac_select"
    ON public.leads FOR SELECT
    TO authenticated
    USING (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager', 'accounts_compliance')
            OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
        )
    );

DROP POLICY IF EXISTS "leads_rbac_insert" ON public.leads;
CREATE POLICY "leads_rbac_insert"
    ON public.leads FOR INSERT
    TO authenticated
    WITH CHECK (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager', 'accounts_compliance')
            OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
        )
    );

DROP POLICY IF EXISTS "leads_rbac_update" ON public.leads;
CREATE POLICY "leads_rbac_update"
    ON public.leads FOR UPDATE
    TO authenticated
    USING (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager', 'accounts_compliance')
            OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
        )
    )
    WITH CHECK (
        public.is_approved_user()
        AND (
            is_demo = TRUE
            OR public.current_pharma_role() IN ('super_admin', 'sales_manager', 'accounts_compliance')
            OR LOWER(TRIM(assigned_to)) = LOWER(TRIM(public.current_exec_name()))
        )
    );

DROP POLICY IF EXISTS "leads_rbac_delete" ON public.leads;
CREATE POLICY "leads_rbac_delete"
    ON public.leads FOR DELETE
    TO authenticated
    USING (
        public.is_approved_user()
        AND public.current_pharma_role() IN ('super_admin', 'sales_manager')
    );

DROP POLICY IF EXISTS "lead_activities_rbac_all" ON public.lead_activities;
CREATE POLICY "lead_activities_rbac_all"
    ON public.lead_activities FOR ALL
    TO authenticated
    USING (
        public.is_approved_user()
        AND EXISTS (
            SELECT 1 FROM public.leads l
             WHERE l.id = lead_activities.lead_id
               AND (
                   l.is_demo = TRUE
                   OR public.current_pharma_role() IN ('super_admin', 'sales_manager', 'accounts_compliance')
                   OR LOWER(TRIM(l.assigned_to)) = LOWER(TRIM(public.current_exec_name()))
               )
        )
    )
    WITH CHECK (
        public.is_approved_user()
        AND EXISTS (
            SELECT 1 FROM public.leads l
             WHERE l.id = lead_activities.lead_id
               AND (
                   l.is_demo = TRUE
                   OR public.current_pharma_role() IN ('super_admin', 'sales_manager', 'accounts_compliance')
                   OR LOWER(TRIM(l.assigned_to)) = LOWER(TRIM(public.current_exec_name()))
               )
        )
    );

DROP POLICY IF EXISTS "lead_sample_dispatches_rbac_all" ON public.lead_sample_dispatches;
CREATE POLICY "lead_sample_dispatches_rbac_all"
    ON public.lead_sample_dispatches FOR ALL
    TO authenticated
    USING (
        public.is_approved_user()
        AND EXISTS (
            SELECT 1 FROM public.leads l
             WHERE l.id = lead_sample_dispatches.lead_id
               AND (
                   l.is_demo = TRUE
                   OR public.current_pharma_role() IN ('super_admin', 'sales_manager', 'accounts_compliance')
                   OR LOWER(TRIM(l.assigned_to)) = LOWER(TRIM(public.current_exec_name()))
               )
        )
    )
    WITH CHECK (
        public.is_approved_user()
        AND EXISTS (
            SELECT 1 FROM public.leads l
             WHERE l.id = lead_sample_dispatches.lead_id
               AND (
                   l.is_demo = TRUE
                   OR public.current_pharma_role() IN ('super_admin', 'sales_manager', 'accounts_compliance')
                   OR LOWER(TRIM(l.assigned_to)) = LOWER(TRIM(public.current_exec_name()))
               )
        )
    );

GRANT SELECT ON public.master_districts TO authenticated;
GRANT SELECT ON public.v_district_availability TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.leads TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lead_activities TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.lead_sample_dispatches TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.lead_code_seq TO authenticated;
GRANT EXECUTE ON FUNCTION public.get_district_availability(TEXT, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.check_lead_duplicate(TEXT, TEXT, BOOLEAN) TO authenticated;
GRANT EXECUTE ON FUNCTION public.convert_lead_to_client(UUID, TEXT, TEXT, DATE, TEXT, DATE, TEXT, TEXT, TEXT, NUMERIC, INTEGER, TEXT, BOOLEAN, TEXT, TEXT) TO authenticated;

COMMIT;
