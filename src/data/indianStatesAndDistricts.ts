// data/indianStatesAndDistricts.ts
// Complete All-India Master Geography: All 28 States + 8 Union Territories (36 total) and official districts.

export const UNION_TERRITORIES = new Set<string>([
  'Andaman and Nicobar Islands',
  'Chandigarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Jammu and Kashmir',
  'Ladakh',
  'Lakshadweep',
  'Puducherry',
]);

export const indianStatesAndDistricts: { [key: string]: string[] } = {
  // --- 28 STATES ---
  'Andhra Pradesh': [
    'Alluri Sitharama Raju', 'Anakapalli', 'Ananthapuramu', 'Annamayya', 'Bapatla',
    'Chittoor', 'Dr. B.R. Ambedkar Konaseema', 'East Godavari', 'Eluru', 'Guntur',
    'Kakinada', 'Krishna', 'Kurnool', 'Nandyal', 'NTR', 'Palnadu',
    'Parvathipuram Manyam', 'Prakasam', 'Sri Potti Sriramulu Nellore', 'Sri Sathya Sai',
    'Srikakulam', 'Tirupati', 'Visakhapatnam', 'Vizianagaram', 'West Godavari', 'Y.S.R. Kadapa',
  ],
  'Arunachal Pradesh': [
    'Anjaw', 'Bichom', 'Changlang', 'Dibang Valley', 'East Kameng', 'East Siang',
    'Kamle', 'Keyi Panyor', 'Kra Daadi', 'Kurung Kumey', 'Lepa Rada', 'Lohit',
    'Longding', 'Lower Dibang Valley', 'Lower Siang', 'Lower Subansiri', 'Namsai',
    'Pakke-Kessang', 'Papum Pare', 'Shi Yomi', 'Siang', 'Tawang', 'Tirap',
    'Upper Siang', 'Upper Subansiri', 'West Kameng', 'West Siang',
  ],
  'Assam': [
    'Bajali', 'Baksa', 'Barpeta', 'Biswanath', 'Bongaigaon', 'Cachar', 'Charaideo',
    'Chirang', 'Darrang', 'Dhemaji', 'Dhubri', 'Dibrugarh', 'Dima Hasao', 'Goalpara',
    'Golaghat', 'Hailakandi', 'Hojai', 'Jorhat', 'Kamrup', 'Kamrup Metropolitan',
    'Karbi Anglong', 'Karimganj', 'Kokrajhar', 'Lakhimpur', 'Majuli', 'Morigaon',
    'Nagaon', 'Nalbari', 'Sivasagar', 'Sonitpur', 'South Salmara-Mankachar',
    'Tamulpur', 'Tinsukia', 'Udalguri', 'West Karbi Anglong',
  ],
  'Bihar': [
    'Araria', 'Arwal', 'Aurangabad', 'Banka', 'Begusarai', 'Bhagalpur', 'Bhojpur',
    'Buxar', 'Darbhanga', 'East Champaran (Motihari)', 'Gaya', 'Gopalganj', 'Jamui',
    'Jehanabad', 'Kaimur (Bhabua)', 'Katihar', 'Khagaria', 'Kishanganj', 'Lakhisarai',
    'Madhepura', 'Madhubani', 'Munger (Monghyr)', 'Muzaffarpur', 'Nalanda', 'Nawada',
    'Patna', 'Purnia (Purnea)', 'Rohtas', 'Saharsa', 'Samastipur', 'Saran',
    'Sheikhpura', 'Sheohar', 'Sitamarhi', 'Siwan', 'Supaul', 'Vaishali', 'West Champaran',
  ],
  'Chhattisgarh': [
    'Balod', 'Baloda Bazar-Bhatapara', 'Balrampur-Ramanujganj', 'Bastar', 'Bemetara',
    'Bijapur', 'Bilaspur', 'Dantewada (South Bastar)', 'Dhamtari', 'Durg',
    'Gariaband', 'Gaurela-Pendra-Marwahi', 'Janjgir-Champa', 'Jashpur',
    'Kabirdham (Kawardha)', 'Kanker (North Bastar)', 'Khairagarh-Chhuikhadan-Gandai',
    'Kondagaon', 'Korba', 'Koriya', 'Mahasamund', 'Manendragarh-Chirmiri-Bharatpur',
    'Mohla-Manpur-Ambagarh Chowki', 'Mungeli', 'Narayanpur', 'Raigarh', 'Raipur',
    'Rajnandgaon', 'Sakti', 'Sarangarh-Bilaigarh', 'Sukma', 'Surajpur', 'Surguja',
  ],
  'Goa': ['North Goa', 'South Goa'],
  'Gujarat': [
    'Ahmedabad', 'Amreli', 'Anand', 'Aravalli', 'Banaskantha (Palanpur)', 'Bharuch',
    'Bhavnagar', 'Botad', 'Chhota Udepur', 'Dahod', 'Dang (Ahwa)', 'Devbhoomi Dwarka',
    'Gandhinagar', 'Gir Somnath', 'Jamnagar', 'Junagadh', 'Kachchh', 'Kheda (Nadiad)',
    'Mahisagar', 'Mehsana', 'Morbi', 'Narmada (Rajpipla)', 'Navsari',
    'Panchmahal (Godhra)', 'Patan', 'Porbandar', 'Rajkot', 'Sabarkantha (Himmatnagar)',
    'Surat', 'Surendranagar', 'Tapi (Vyara)', 'Vadodara', 'Valsad',
  ],
  'Haryana': [
    'Ambala', 'Bhiwani', 'Charkhi Dadri', 'Faridabad', 'Fatehabad', 'Gurugram (Gurgaon)',
    'Hisar', 'Jhajjar', 'Jind', 'Kaithal', 'Karnal', 'Kurukshetra', 'Mahendragarh',
    'Nuh', 'Palwal', 'Panchkula', 'Panipat', 'Rewari', 'Rohtak', 'Sirsa', 'Sonipat',
    'Yamunanagar',
  ],
  'Himachal Pradesh': [
    'Bilaspur', 'Chamba', 'Hamirpur', 'Kangra', 'Kinnaur', 'Kullu',
    'Lahaul and Spiti', 'Mandi', 'Shimla', 'Sirmaur', 'Solan', 'Una',
  ],
  'Jharkhand': [
    'Bokaro', 'Chatra', 'Deoghar', 'Dhanbad', 'Dumka', 'East Singhbhum', 'Garhwa',
    'Giridih', 'Godda', 'Gumla', 'Hazaribagh', 'Jamtara', 'Khunti', 'Koderma',
    'Latehar', 'Lohardaga', 'Pakur', 'Palamu', 'Ramgarh', 'Ranchi', 'Sahibganj',
    'Seraikela Kharsawan', 'Simdega', 'West Singhbhum',
  ],
  'Karnataka': [
    'Bagalkot', 'Ballari (Bellary)', 'Belagavi (Belgaum)', 'Bengaluru Rural',
    'Bengaluru Urban', 'Bidar', 'Chamarajanagar', 'Chikkaballapur',
    'Chikkamagaluru (Chikmagalur)', 'Chitradurga', 'Dakshina Kannada', 'Davanagere',
    'Dharwad', 'Gadag', 'Hassan', 'Haveri', 'Kalaburagi (Gulbarga)', 'Kodagu',
    'Kolar', 'Koppal', 'Mandya', 'Mysuru (Mysore)', 'Raichur', 'Ramanagara',
    'Shivamogga (Shimoga)', 'Tumakuru (Tumkur)', 'Udupi', 'Uttara Kannada (Karwar)',
    'Vijayanagara', 'Vijayapura (Bijapur)', 'Yadgir',
  ],
  'Kerala': [
    'Alappuzha', 'Ernakulam', 'Idukki', 'Kannur', 'Kasaragod', 'Kollam', 'Kottayam',
    'Kozhikode', 'Malappuram', 'Palakkad', 'Pathanamthitta', 'Thiruvananthapuram',
    'Thrissur', 'Wayanad',
  ],
  'Madhya Pradesh': [
    'Agar Malwa', 'Alirajpur', 'Anuppur', 'Ashoknagar', 'Balaghat', 'Barwani', 'Betul',
    'Bhind', 'Bhopal', 'Burhanpur', 'Chhatarpur', 'Chhindwara', 'Damoh', 'Datia',
    'Dewas', 'Dhar', 'Dindori', 'Guna', 'Gwalior', 'Harda', 'Indore', 'Jabalpur',
    'Jhabua', 'Katni', 'Khandwa', 'Khargone', 'Maihar', 'Mandla', 'Mandsaur',
    'Mauganj', 'Morena', 'Narmadapuram (Hoshangabad)', 'Narsinghpur', 'Neemuch',
    'Niwari', 'Pandhurna', 'Panna', 'Raisen', 'Rajgarh', 'Ratlam', 'Rewa', 'Sagar',
    'Satna', 'Sehore', 'Seoni', 'Shahdol', 'Shajapur', 'Sheopur', 'Shivpuri',
    'Sidhi', 'Singrauli', 'Tikamgarh', 'Ujjain', 'Umaria', 'Vidisha',
  ],
  'Maharashtra': [
    'Ahilyanagar (Ahmednagar)', 'Akola', 'Amravati', 'Beed', 'Bhandara', 'Buldhana',
    'Chandrapur', 'Chhatrapati Sambhajinagar (Aurangabad)', 'Dharashiv (Osmanabad)',
    'Dhule', 'Gadchiroli', 'Gondia', 'Hingoli', 'Jalgaon', 'Jalna', 'Kolhapur',
    'Latur', 'Mumbai', 'Mumbai Suburban', 'Nagpur', 'Nanded', 'Nandurbar', 'Nashik',
    'Palghar', 'Parbhani', 'Pune', 'Raigad', 'Ratnagiri', 'Sangli', 'Satara',
    'Sindhudurg', 'Solapur', 'Thane', 'Wardha', 'Washim', 'Yavatmal',
  ],
  'Manipur': [
    'Bishnupur', 'Chandel', 'Churachandpur', 'Imphal East', 'Imphal West', 'Jiribam',
    'Kakching', 'Kamjong', 'Kangpokpi', 'Noney', 'Pherzawl', 'Senapati',
    'Tamenglong', 'Tengnoupal', 'Thoubal', 'Ukhrul',
  ],
  'Meghalaya': [
    'East Garo Hills', 'East Jaintia Hills', 'East Khasi Hills',
    'Eastern West Khasi Hills', 'North Garo Hills', 'Ri Bhoi', 'South Garo Hills',
    'South West Garo Hills', 'South West Khasi Hills', 'West Garo Hills',
    'West Jaintia Hills', 'West Khasi Hills',
  ],
  'Mizoram': [
    'Aizawl', 'Champhai', 'Hnahthial', 'Khawzawl', 'Kolasib', 'Lawngtlai',
    'Lunglei', 'Mamit', 'Saitual', 'Serchhip', 'Siaha',
  ],
  'Nagaland': [
    'Chümoukedima', 'Dimapur', 'Kiphire', 'Kohima', 'Longleng', 'Mokokchung', 'Mon',
    'Niuland', 'Noklak', 'Peren', 'Phek', 'Shamator', 'Tseminyü', 'Tuensang',
    'Wokha', 'Zunheboto',
  ],
  'Odisha': [
    'Angul', 'Balangir', 'Balasore', 'Bargarh', 'Bhadrak', 'Boudh', 'Cuttack',
    'Deogarh', 'Dhenkanal', 'Gajapati', 'Ganjam', 'Jagatsinghpur', 'Jajpur',
    'Jharsuguda', 'Kalahandi', 'Kandhamal', 'Kendrapara', 'Kendujhar (Keonjhar)',
    'Khordha', 'Koraput', 'Malkangiri', 'Mayurbhanj', 'Nabarangpur', 'Nayagarh',
    'Nuapada', 'Puri', 'Rayagada', 'Sambalpur', 'Subarnapur (Sonepur)', 'Sundargarh',
  ],
  'Punjab': [
    'Amritsar', 'Barnala', 'Bathinda', 'Faridkot', 'Fatehgarh Sahib', 'Fazilka',
    'Ferozepur', 'Gurdaspur', 'Hoshiarpur', 'Jalandhar', 'Kapurthala', 'Ludhiana',
    'Malerkotla', 'Mansa', 'Moga', 'Pathankot', 'Patiala', 'Rupnagar',
    'Sahibzada Ajit Singh Nagar (Mohali)', 'Sangrur',
    'Shahid Bhagat Singh Nagar (Nawanshahr)', 'Sri Muktsar Sahib', 'Tarn Taran',
  ],
  'Rajasthan': [
    'Ajmer', 'Alwar', 'Anupgarh', 'Balotra', 'Banswara', 'Baran', 'Barmer',
    'Beawar', 'Bharatpur', 'Bhilwara', 'Bikaner', 'Bundi', 'Chittorgarh', 'Churu',
    'Dausa', 'Deeg', 'Dholpur', 'Didwana-Kuchaman', 'Dudu', 'Dungarpur',
    'Gangapur City', 'Hanumangarh', 'Jaipur', 'Jaisalmer', 'Jalore', 'Jhalawar',
    'Jhunjhunu', 'Jodhpur', 'Karauli', 'Kekri', 'Khairthal-Tijara', 'Kota',
    'Kotputli-Behror', 'Nagaur', 'Neem Ka Thana', 'Pali', 'Phalodi', 'Pratapgarh',
    'Rajsamand', 'Salumbar', 'Sanchore', 'Sawai Madhopur', 'Shahpura', 'Sikar',
    'Sirohi', 'Sri Ganganagar', 'Tonk', 'Udaipur',
  ],
  'Sikkim': ['Gangtok', 'Gyalshing', 'Mangan', 'Namchi', 'Pakyong', 'Soreng'],
  'Tamil Nadu': [
    'Ariyalur', 'Chengalpattu', 'Chennai', 'Coimbatore', 'Cuddalore', 'Dharmapuri',
    'Dindigul', 'Erode', 'Kallakurichi', 'Kanchipuram', 'Kanyakumari', 'Karur',
    'Krishnagiri', 'Madurai', 'Mayiladuthurai', 'Nagapattinam', 'Namakkal',
    'Nilgiris', 'Perambalur', 'Pudukkottai', 'Ramanathapuram', 'Ranipet', 'Salem',
    'Sivaganga', 'Tenkasi', 'Thanjavur', 'Theni', 'Thoothukudi (Tuticorin)',
    'Tiruchirappalli', 'Tirunelveli', 'Tirupattur', 'Tiruppur', 'Tiruvallur',
    'Tiruvannamalai', 'Tiruvarur', 'Vellore', 'Viluppuram', 'Virudhunagar',
  ],
  'Telangana': [
    'Adilabad', 'Bhadradri Kothagudem', 'Hanumakonda', 'Hyderabad', 'Jagtial',
    'Jangaon', 'Jayashankar Bhupalpally', 'Jogulamba Gadwal', 'Kamareddy',
    'Karimnagar', 'Khammam', 'Kumuram Bheem Asifabad', 'Mahabubabad',
    'Mahabubnagar', 'Mancherial', 'Medak', 'Medchal–Malkajgiri', 'Mulugu',
    'Nagarkurnool', 'Nalgonda', 'Narayanpet', 'Nirmal', 'Nizamabad', 'Peddapalli',
    'Rajanna Sircilla', 'Ranga Reddy', 'Sangareddy', 'Siddipet', 'Suryapet',
    'Vikarabad', 'Wanaparthy', 'Warangal', 'Yadadri Bhuvanagiri',
  ],
  'Tripura': [
    'Dhalai', 'Gomati', 'Khowai', 'North Tripura', 'Sepahijala',
    'South Tripura', 'Unakoti', 'West Tripura',
  ],
  'Uttar Pradesh': [
    'Agra', 'Aligarh', 'Ambedkar Nagar', 'Amethi', 'Amroha', 'Auraiya', 'Ayodhya',
    'Azamgarh', 'Baghpat', 'Bahraich', 'Ballia', 'Balrampur', 'Banda', 'Barabanki',
    'Bareilly', 'Basti', 'Bhadohi', 'Bijnor', 'Budaun', 'Bulandshahr', 'Chandauli',
    'Chitrakoot', 'Deoria', 'Etah', 'Etawah', 'Farrukhabad', 'Fatehpur',
    'Firozabad', 'Gautam Buddha Nagar', 'Ghaziabad', 'Ghazipur', 'Gonda',
    'Gorakhpur', 'Hamirpur', 'Hapur', 'Hardoi', 'Hathras', 'Jalaun', 'Jaunpur',
    'Jhansi', 'Kannauj', 'Kanpur Dehat', 'Kanpur Nagar', 'Kasganj', 'Kaushambi',
    'Kushinagar', 'Lakhimpur Kheri', 'Lalitpur', 'Lucknow', 'Maharajganj', 'Mahoba',
    'Mainpuri', 'Mathura', 'Mau', 'Meerut', 'Mirzapur', 'Moradabad',
    'Muzaffarnagar', 'Pilibhit', 'Pratapgarh', 'Prayagraj', 'Raebareli', 'Rampur',
    'Saharanpur', 'Sambhal', 'Sant Kabir Nagar', 'Shahjahanpur', 'Shamli',
    'Shravasti', 'Siddharthnagar', 'Sitapur', 'Sonbhadra', 'Sultanpur', 'Unnao',
    'Varanasi',
  ],
  'Uttarakhand': [
    'Almora', 'Bageshwar', 'Chamoli', 'Champawat', 'Dehradun', 'Haridwar',
    'Nainital', 'Pauri Garhwal', 'Pithoragarh', 'Rudraprayag', 'Tehri Garhwal',
    'Udham Singh Nagar', 'Uttarkashi',
  ],
  'West Bengal': [
    'Alipurduar', 'Bankura', 'Birbhum', 'Cooch Behar', 'Dakshin Dinajpur',
    'Darjeeling', 'Hooghly', 'Howrah', 'Jalpaiguri', 'Jhargram', 'Kalimpong',
    'Kolkata', 'Malda', 'Murshidabad', 'Nadia', 'North 24 Parganas',
    'Paschim Bardhaman', 'Paschim Medinipur', 'Purba Bardhaman', 'Purba Medinipur',
    'Purulia', 'South 24 Parganas', 'Uttar Dinajpur',
  ],

  // --- 8 UNION TERRITORIES ---
  'Andaman and Nicobar Islands': ['Nicobar', 'North and Middle Andaman', 'South Andaman'],
  'Chandigarh': ['Chandigarh'],
  'Dadra and Nagar Haveli and Daman and Diu': ['Dadra and Nagar Haveli', 'Daman', 'Diu'],
  'Delhi': [
    'Central Delhi', 'East Delhi', 'New Delhi', 'North Delhi', 'North East Delhi',
    'North West Delhi', 'Shahdara', 'South Delhi', 'South East Delhi',
    'South West Delhi', 'West Delhi',
  ],
  'Jammu and Kashmir': [
    'Anantnag', 'Bandipora', 'Baramulla', 'Budgam', 'Doda', 'Ganderbal', 'Jammu',
    'Kathua', 'Kishtwar', 'Kulgam', 'Kupwara', 'Poonch', 'Pulwama', 'Rajouri',
    'Ramban', 'Reasi', 'Samba', 'Shopian', 'Srinagar', 'Udhampur',
  ],
  'Ladakh': ['Kargil', 'Leh'],
  'Lakshadweep': ['Lakshadweep'],
  'Puducherry': ['Karaikal', 'Mahe', 'Puducherry', 'Yanam'],
};

export const indianStates: string[] = Object.keys(indianStatesAndDistricts).sort((a, b) =>
  a.localeCompare(b),
);

export const ALL_INDIAN_STATES_AND_UTS = indianStates;

const STATE_ABBR_TO_MASTER: Record<string, string> = {
  up: 'Uttar Pradesh',
  mp: 'Madhya Pradesh',
  wb: 'West Bengal',
  hp: 'Himachal Pradesh',
  jk: 'Jammu and Kashmir',
  'j&k': 'Jammu and Kashmir',
  rj: 'Rajasthan',
  mh: 'Maharashtra',
  gj: 'Gujarat',
  pb: 'Punjab',
  hr: 'Haryana',
  br: 'Bihar',
  jh: 'Jharkhand',
  od: 'Odisha',
  or: 'Odisha',
  ts: 'Telangana',
  tg: 'Telangana',
  ap: 'Andhra Pradesh',
  tn: 'Tamil Nadu',
  ka: 'Karnataka',
  kl: 'Kerala',
  uk: 'Uttarakhand',
  ua: 'Uttarakhand',
  cg: 'Chhattisgarh',
  dl: 'Delhi',
  as: 'Assam',
  ga: 'Goa',
  sk: 'Sikkim',
  tr: 'Tripura',
  mn: 'Manipur',
  mz: 'Mizoram',
  nl: 'Nagaland',
  ml: 'Meghalaya',
  ar: 'Arunachal Pradesh',
  ch: 'Chandigarh',
  py: 'Puducherry',
};

const CITY_ALIAS_TO_STATE: Record<string, string> = {
  kolkata: 'West Bengal',
  calcutta: 'West Bengal',
  baripura: 'West Bengal',
  purliya: 'West Bengal',
  purulia: 'West Bengal',
  howrah: 'West Bengal',
  siliguri: 'West Bengal',
  asansol: 'West Bengal',
  durgapur: 'West Bengal',
  silchar: 'Assam',
  guwahati: 'Assam',
  dibrugarh: 'Assam',
  jorhat: 'Assam',
  mau: 'Uttar Pradesh',
  kanuj: 'Uttar Pradesh',
  kannauj: 'Uttar Pradesh',
  deoria: 'Uttar Pradesh',
  gorakhpur: 'Uttar Pradesh',
  shravasti: 'Uttar Pradesh',
  bahraich: 'Uttar Pradesh',
  sitapur: 'Uttar Pradesh',
  allahabad: 'Uttar Pradesh',
  prayagraj: 'Uttar Pradesh',
  lucknow: 'Uttar Pradesh',
  kanpur: 'Uttar Pradesh',
  varanasi: 'Uttar Pradesh',
  banaras: 'Uttar Pradesh',
  agra: 'Uttar Pradesh',
  noida: 'Uttar Pradesh',
  ghaziabad: 'Uttar Pradesh',
  meerut: 'Uttar Pradesh',
  bareilly: 'Uttar Pradesh',
  aligarh: 'Uttar Pradesh',
  patna: 'Bihar',
  bhagalpur: 'Bihar',
  gaya: 'Bihar',
  muzaffarpur: 'Bihar',
  darbhanga: 'Bihar',
  purnia: 'Bihar',
  deoghar: 'Jharkhand',
  deoghari: 'Jharkhand',
  jhumri: 'Jharkhand',
  telaiya: 'Jharkhand',
  ranchi: 'Jharkhand',
  dhanbad: 'Jharkhand',
  jamshedpur: 'Jharkhand',
  bokaro: 'Jharkhand',
  gunna: 'Madhya Pradesh',
  guna: 'Madhya Pradesh',
  indore: 'Madhya Pradesh',
  bhopal: 'Madhya Pradesh',
  jabalpur: 'Madhya Pradesh',
  gwalior: 'Madhya Pradesh',
  ujjain: 'Madhya Pradesh',
  kota: 'Rajasthan',
  jhalawar: 'Rajasthan',
  bikaner: 'Rajasthan',
  jaipur: 'Rajasthan',
  churu: 'Rajasthan',
  jodhpur: 'Rajasthan',
  udaipur: 'Rajasthan',
  ajmer: 'Rajasthan',
  alwar: 'Rajasthan',
  cuttak: 'Odisha',
  cuttack: 'Odisha',
  bhubaneswar: 'Odisha',
  rourkela: 'Odisha',
  nasik: 'Maharashtra',
  nashik: 'Maharashtra',
  mumbai: 'Maharashtra',
  pune: 'Maharashtra',
  nagpur: 'Maharashtra',
  thane: 'Maharashtra',
  aurangabad: 'Maharashtra',
  kolhapur: 'Maharashtra',
  solapur: 'Maharashtra',
  hyderabad: 'Telangana',
  secunderabad: 'Telangana',
  warangal: 'Telangana',
  nizamabad: 'Telangana',
  ahmedabad: 'Gujarat',
  surat: 'Gujarat',
  vadodara: 'Gujarat',
  rajkot: 'Gujarat',
  srinagar: 'Jammu and Kashmir',
  shopian: 'Jammu and Kashmir',
  baramulla: 'Jammu and Kashmir',
  jammu: 'Jammu and Kashmir',
  anantnag: 'Jammu and Kashmir',
  ludhiana: 'Punjab',
  amritsar: 'Punjab',
  jalandhar: 'Punjab',
  patiala: 'Punjab',
  bathinda: 'Punjab',
  mohali: 'Punjab',
  gurugram: 'Haryana',
  gurgaon: 'Haryana',
  faridabad: 'Haryana',
  panipat: 'Haryana',
  ambala: 'Haryana',
  bengaluru: 'Karnataka',
  bangalore: 'Karnataka',
  mysuru: 'Karnataka',
  chennai: 'Tamil Nadu',
  coimbatore: 'Tamil Nadu',
  madurai: 'Tamil Nadu',
  kochi: 'Kerala',
  thiruvananthapuram: 'Kerala',
  visakhapatnam: 'Andhra Pradesh',
  vijayawada: 'Andhra Pradesh',
  dehradun: 'Uttarakhand',
  haridwar: 'Uttarakhand',
  shimla: 'Himachal Pradesh',
  baddi: 'Himachal Pradesh',
  raipur: 'Chhattisgarh',
  bilaspur: 'Chhattisgarh',
};

// Build reverse District -> State lookup map once at module load
const DISTRICT_TO_MASTER_STATE = new Map<string, string>();
for (const [stateName, districts] of Object.entries(indianStatesAndDistricts)) {
  for (const dist of districts) {
    const clean = dist.toLowerCase().replace(/\([^)]*\)/g, '').trim();
    if (clean && !DISTRICT_TO_MASTER_STATE.has(clean)) {
      DISTRICT_TO_MASTER_STATE.set(clean, stateName);
    }
  }
}

function resolveSingleStateToken(raw?: string | null): string | null {
  if (!raw) return null;
  const cleaned = raw
    .replace(/[.,;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!cleaned || /^(unknown|unassigned|n\/a|na|none|-+)$/i.test(cleaned)) return null;

  const lower = cleaned.toLowerCase().replace(/\band\b/g, 'and').replace(/&/g, 'and').replace(/\s+/g, ' ').trim();

  // 1. Exact state name match
  const exact = indianStates.find((s) => s.toLowerCase() === lower);
  if (exact) return exact;

  // 2. Direct abbreviation match
  if (STATE_ABBR_TO_MASTER[lower]) return STATE_ABBR_TO_MASTER[lower];

  // 3. Embedded full state name (e.g. "Bhagalpur Bihar", "North Bengal West Bengal")
  const embeddedState = indianStates.find((s) => {
    const sl = s.toLowerCase();
    return sl.length >= 4 && lower.includes(sl);
  });
  if (embeddedState) return embeddedState;

  // 4. Split by /, -, comma, whitespace and inspect tokens for state abbreviations, aliases, or master districts
  const segments = cleaned.split(/[/,\-]+/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    const sl = seg.toLowerCase();
    if (STATE_ABBR_TO_MASTER[sl]) return STATE_ABBR_TO_MASTER[sl];
    if (CITY_ALIAS_TO_STATE[sl]) return CITY_ALIAS_TO_STATE[sl];
    if (DISTRICT_TO_MASTER_STATE.has(sl)) return DISTRICT_TO_MASTER_STATE.get(sl)!;
  }

  // 5. Word-level scan (e.g. "kanuj up", "baripura kolkata", "Purliya WB")
  const words = lower.split(/\s+/).filter(Boolean);
  for (let i = words.length - 1; i >= 0; i--) {
    const w = words[i];
    if (STATE_ABBR_TO_MASTER[w]) return STATE_ABBR_TO_MASTER[w];
    if (CITY_ALIAS_TO_STATE[w]) return CITY_ALIAS_TO_STATE[w];
    if (DISTRICT_TO_MASTER_STATE.has(w)) return DISTRICT_TO_MASTER_STATE.get(w)!;
  }

  return null;
}

export function resolveMasterStateName(raw?: string | null, districtHint?: string | null): string | null {
  const fromState = resolveSingleStateToken(raw);
  if (fromState) return fromState;

  const fromDistrict = resolveSingleStateToken(districtHint);
  if (fromDistrict) return fromDistrict;

  if (!raw) return null;
  const trimmed = raw.replace(/[.,;]+$/g, '').trim();
  if (!trimmed || /^(unknown|unassigned|n\/a|na|none|-+)$/i.test(trimmed)) return null;
  return trimmed;
}

export interface StateFilterOption {
  value: string;
  label: string;
  count: number;
  isUnionTerritory: boolean;
}

/**
 * Returns all 36 Indian States & UTs with active partner counts (e.g. "Maharashtra (1)", "Haryana (0)").
 */
export function buildStateFilterOptions(
  customers: { state?: string | null }[],
): StateFilterOption[] {
  const counts = new Map<string, number>();
  for (const c of customers) {
    const resolved = resolveMasterStateName(c.state);
    if (resolved) {
      counts.set(resolved, (counts.get(resolved) ?? 0) + 1);
    }
  }

  return indianStates.map((state) => {
    const count = counts.get(state) ?? 0;
    return {
      value: state,
      label: `${state} (${count})`,
      count,
      isUnionTerritory: UNION_TERRITORIES.has(state),
    };
  });
}
