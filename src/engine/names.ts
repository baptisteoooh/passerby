/**
 * People's names, found by plain rules: a list of common US first names, and the words that announce a name.
 * A rare first name with nothing around it can still pass: the person reads the note before posting it.
 */

const FIRST = new Set(`
Aaron Abigail Adam Adrian Aidan Aiden Alan Albert Alejandro Alex Alexander Alexandra Alexis Alfred Alice Alicia Alison Allan Allen Allison Alyssa Amanda Amber Amelia Amir Amy Ana Andre Andrea Andrew Angela Angelica Angie Anita Ann Anna Anne Annette Annie Anthony Antonio Arjun Arlene Arnold Arthur Ashley Audrey Ava
Barbara Barry Beatrice Becky Ben Benjamin Bernard Bernice Beth Bethany Betty Beverly Bill Billy Bob Bobby Bonnie Brad Bradley Brandon Brenda Brendan Brent Brett Brian Brianna Bridget Brittany Bruce Bryan
Caitlin Caleb Calvin Cameron Camille Carl Carla Carlos Carmen Carol Caroline Carolyn Carrie Casey Catherine Cathy Cecilia Chad Charlene Charles Charlie Cheryl Chloe Chris Christian Christina Christine Christopher Cindy Claire Clara Clarence Claudia Clifford Clyde Cody Colin Colleen Connor Connie Corey Cory Craig Crystal Curtis Cynthia
Daisy Dale Dan Dana Daniel Danielle Danny Darlene Darrell Darren Darryl Dave David Dean Deanna Debbie Deborah Debra Denise Dennis Derek Derrick Diana Diane Diego Dolores Don Donald Donna Doris Dorothy Doug Douglas Duane Dustin Dylan
Earl Eddie Edgar Edith Edna Eduardo Edward Edwin Eileen Elaine Eleanor Elena Eli Elijah Elizabeth Ella Ellen Elsie Emily Emma Eric Erica Erik Erika Erin Ernest Ethan Ethel Eugene Eva Evan Evelyn
Fatima Felicia Fernando Florence Floyd Frances Francis Francisco Frank Franklin Fred Frederick
Gabriel Gabriela Gabriella Gabrielle Gail Gary Gavin Gene Geoffrey George Gerald Geraldine Gina Gladys Glen Glenn Gloria Gordon Greg Gregory Gwen
Hailey Haley Hannah Harold Harry Harvey Heather Hector Heidi Helen Henry Herbert Herman Holly Howard Hugh Ian Ibrahim Irene Isaac Isabel Isabella Isaiah Ivan
Jack Jackie Jacob Jacqueline Jade Jaime Jake James Jamie Jan Jane Janet Janice Jared Jasmine Jason Javier Jay Jean Jeanette Jeff Jeffrey Jen Jenna Jennifer Jenny Jeremiah Jeremy Jerome Jerry Jesse Jessica Jesus Jill Jim Jimmy Joan Joann Joanna Joanne Jocelyn Jodi Joe Joel John Johnny Jon Jonathan Jordan Jorge Jose Joseph Josephine Joshua Josh Joyce Juan Juanita Judith Judy Julia Julian Julie Justin
Kaitlyn Karen Karl Karla Kate Katelyn Katherine Kathleen Kathryn Kathy Katie Katrina Kayla Keith Kelly Kelsey Ken Kenneth Kenny Kerry Kevin Kim Kimberly Kirk Kristen Kristin Kristina Kristine Kurt Kyle
Larry Latoya Laura Lauren Laurie Lawrence Leah Lee Leo Leon Leonard Leroy Leslie Lester Lewis Liam Lillian Lily Linda Lindsay Lindsey Lisa Liz Lloyd Logan Lois Lori Lorraine Louis Louise Lucas Lucia Lucille Lucy Luis Luke Lynn
Mackenzie Manuel Marc Marcia Marcus Margaret Maria Marie Marilyn Mario Marion Marissa Marjorie Marlene Martha Martin Marvin Mary Mason Mateo Matt Matthew Maureen Maurice Maxine Megan Mei Melanie Melinda Melissa Melvin Meredith Mia Michael Micheal Michele Michelle Miguel Mike Mildred Milton Mindy Miranda Misty Mitchell Mohamed Mohammed Muhammad Molly Monica Monique Morgan
Nancy Naomi Natalie Natasha Nathan Nathaniel Neil Nicholas Nick Nicole Nina Noah Noel Nora Norma Norman Olga Olivia Omar Oscar Owen
Pam Pamela Patricia Patrick Patty Paul Paula Pauline Pedro Peggy Penny Peter Philip Phillip Phyllis Priya Quentin
Rachel Rafael Ralph Ramon Randall Randy Raul Ray Raymond Rebecca Regina Renee Rhonda Ricardo Richard Rick Ricky Riley Rita Rob Robert Roberta Roberto Robin Rodney Roger Roland Ron Ronald Ronnie Rosa Rosemary Ross Roy Ruben Russell Ruth Ryan
Sabrina Sally Sam Samantha Samuel Sandra Sandy Sara Sarah Scott Sean Sergio Seth Shane Shannon Sharon Shaun Shawn Sheila Shelby Shelly Sherri Sherry Shirley Sidney Sierra Sofia Sonia Sophia Sophie Spencer Stacey Stacy Stanley Stella Stephanie Stephen Steve Steven Stuart Sue Susan Suzanne Svetlana Sylvia
Tamara Tammy Tanya Tara Taylor Ted Teresa Terrance Terri Terry Theodore Theresa Thomas Tiffany Tim Timothy Tina Todd Tom Tommy Toni Tony Tonya Tracey Traci Tracy Travis Trevor Tristan Troy Tyler Tyrone
Valerie Vanessa Vernon Veronica Vicki Vicky Victor Victoria Vincent Vivian Walter Wanda Wayne Wendy Wesley Whitney William Willie Xavier Yolanda Yusuf Yvonne Zachary Zoe`.trim().split(/\s+/));
/** First names that are also months, plain words, places or surnames of diseases: they need a family name after them. */
const UNSURE = new Set("April Austin Brandon Chad Christian Charlotte Dakota Dale Dallas Dawn Dean Don Drew Eugene Faith Florence Frank Franklin Gene Georgia Grace Grant Holly Hope Hunter Israel Ivy Jackson Jade Jan Jay Jordan Joy June Lee Logan Madison Mark Mason May Milton Morgan Penny Ray Rich Robin Rose Ruby Sandy Savannah Sharon Summer Sydney Troy Vernon Victoria Virginia Wayne Will".split(" "));

const WORD = "[A-Z][\\p{Ll}]*(?:['’-]?[A-Z]?[\\p{Ll}]+)+|[A-Z]['’][A-Z][\\p{L}]+|[A-Z]{2,}(?:['’-][A-Z]+)*";
const SURNAME = `(?:\\s+[A-Z]\\.?(?![\\p{L}\\d'’]))?(?:\\s+(?:(?:van|von|de|del|la|der|bin|al)\\s+){0,2}(?:${WORD})(?![\\p{L}\\d])){0,3}`;
/** "Wilson disease", "Down syndrome", "Hodgkin lymphoma": a name that belongs to medicine. */
const MEDICINE = /^\s+(?:(?:cell|muscular|coma|cerebellar)\s+)?(?:disease|syndrome|phenomenon|sign|disorder|palsy|lymphoma|sarcoma|tumou?r|criteria|score|scale|test|classification|procedure|fracture|reflex|maneuver|manoeuvre|catheter|cells?|bod(?:y|ies)|stain|index|gravis|contracture|thyroiditis|virus|anemia|ulcer|nodes?|spots?|lines?|encephalopathy|dystrophy|deformity|classification|stage|sarcoidosis|equation|ataxia|chorea|hernia|clamps?|forceps|retractor|murmur|nodules?|surgery|repair|cyst|triad|aneurysm|tube|drain|needle|incision|position|esophagus|granulomatosis|law|effect|formula|paralysis|protocol|pouch|maneuvre|line|incontinence|ganglion|duct)\b|^['’]s\s+(?:disease|syndrome|phenomenon|sign|disorder|palsy|lymphoma|sarcoma|law|triad|contracture|thyroiditis|esophagus)\b/i;
/** "Jay Peak", "Franklin County", "Mary Fletcher Hospital": places, which the finder reads. */
const PLACE = /^\s*(?:Peak|Lake|Mountain|Mount|River|Falls|Valley|County|Town|Village|Street|Road|Hospital|Clinic|Medical|Health|University|College|School|Academy|Center|Centre|Church|Inn|Farm|Island|Park)\b/;
/** Capital words that follow a name without belonging to it. */
const NOT_SURNAME = /^(?:I|II|III|IV|MD|DO|NP|PA|RN|OT|PT|CT|MRI|ECG|EKG|ED|ER|ICU|DOB|MRN|YO|BP|HR|HIV|MS|SLE|IBD|COPD|TB|UC|CKD|DM|HTN|CHF|AF|No|He|She|His|Her|They|The|This|Today|Seen|Has|Is|Was|On|With|Crohn|Parkinson|Alzheimer|Graves|Hashimoto|Hodgkin|Marfan|Down|Lyme|Raynaud|Wilson|Cushing|Addison|Huntington|Vermont|Male|Female|MALE|FEMALE|Scientist|Caucasian|Hispanic|Asian|African|American|European|Jewish|Muslim|Christian|English|Spanish|French|German|Indian|Chinese|Black|White|Latina|Latino|Native|Admitted|Discharged|Referred|Known|Status)$/;

/** Words of medicine that a title or a list writes with a capital: "Chest Pain, 45M", "Pt C. Diff positive". */
const CLINICAL = /(?:itis|osis|emia|pathy|oma|globin|uria|pnea|algia|plegia|ectomy|penia|megaly|rrhea|rrhage|cillin|mycin|statin|prazole|sartan|olol|mab|pril)$|^(?:Abdominal|Abscess|Acute|Albicans|Albumin|Ankle|Arrest|Arthritis|Asthma|Atrial|Attack|Aureus|Back|Bilateral|Bili|Bilirubin|Bleed|Bleeding|Blood|Bowel|Brain|Breast|Breath|Burgdorferi|Cancer|Cardiac|Chest|Chronic|Coli|Cough|Creatinine|Diabetes|Diarrhea|Diff|Difficile|Dizziness|Edema|Elevated|Embolism|Epidermidis|Epilepsy|Facial|Failure|Faecalis|Falciparum|Fatigue|Fever|Fib|Foot|Fracture|Hand|Headache|Heart|Hip|Hypertension|Infection|Influenzae|Injury|Joint|Kidney|Knee|Left|Leg|Liver|Loss|Low|Lung|Migraine|Mild|Muscle|Nausea|Neck|New|Numbness|Onset|Pain|Palpitations|Pelvic|Persistent|Pneumoniae|Potassium|Pregnancy|Pressure|Pylori|Rash|Recurrent|Refractory|Renal|Right|Seizures?|Severe|Shortness|Shoulder|Skin|Sodium|Spinal|Staph|Strep|Stroke|Sudden|Swelling|Syncope|Tach|Thyroid|Troponin|Tylenol|Ulcer|Unexplained|Vision|Vomiting|Weakness|Weight|Wound)$/i;
const clinical = (words: string) => words.split(/[\s,]+/).some((word) => CLINICAL.test(word));

/** Family names that are not also a disease, a sign or a place: next to another capital word they make a person. */
const FAMILY = /^(?:Ahmed|Chaudhary|Chowdhury|Diaz|Fernandez|Garcia|Gomez|Gonzales|Gonzalez|Gutierrez|Hernandez|Hoang|Huang|Hussain|Huynh|Kaur|Khan|Kowalski|Lopez|Martinez|Mohammed|Muhammad|Nguyen|O['’]Brien|Patel|Perez|Pham|Ramirez|Rodriguez|Sanchez|Sharma|Singh|Torres|Tran|Vasquez|Zhang)$/;
/** First names that are never a plain word, for notes typed without capitals: "saw maria gonzalez today". */
const plainName = (word: string) => {
  const name = word[0]!.toUpperCase() + word.slice(1);
  return FIRST.has(name) && !UNSURE.has(name) && !/^(?:amber|art|barry|bill|billy|bob|bobby|carol|chase|clay|cliff|cody|colin|craig|crystal|daisy|dan|dana|dave|earl|eve|gail|gary|ginger|glen|guy|harry|heather|heidi|iris|jack|jean|jerry|jimmy|josh|ken|kelly|lance|lily|mike|miles|nancy|nick|norm|olive|oscar|pam|pat|patty|paul|pearl|peg|peggy|pete|ralph|randy|reed|ricky|rob|robert|roger|ron|rosemary|ross|roy|russell|ruth|sally|sam|scott|sean|sierra|sue|taylor|ted|tim|toby|tom|tony|tracy|vic|victor|wanda|wendy|whitney)$/.test(word);
};
/** What can follow a first name without being a family name. */
const NOT_FAMILY = /(?:ed|ing|ly|ile|ic|ive|ous|ant|ent|able)$|^(?:is|was|has|had|and|who|with|for|from|again|today|tonight|yesterday|now|this|last|next|in|on|at|to|by|about|because|since|after|before|when|while|then|due|came|says|feels|went|got|had|does|did|will|can|may|her|his|their|the|alone|twice|once|first|here|back|well|but|or|as|age|aged|male|female)$/;

/** "KAREN", "Karen's" and "Jean-Pierre" are looked up as Karen and Jean. */
const title = (word: string) => {
  const base = word.replace(/['’][sS]$/, "").split("-")[0]!;
  return /^[A-Z'’]+$/.test(base) ? base[0] + base.slice(1).toLowerCase() : base;
};

type Found = { start: number; end: number };

/** Places of the note that hold a person's name. */
export function findNames(text: string): Found[] {
  const found: Found[] = [];
  const add = (start: number, words: string, sure: boolean) => {
    // "John MRI" is John and a scan: stop at the first word that is not a name.
    const parts = [...words.matchAll(/\S+/g)];
    let end = 0, count = 0;
    for (const part of parts) {
      if (NOT_SURNAME.test(part[0].replace(/[,.]$/, ""))) break;
      end = part.index + part[0].length; count++;
    }
    if (count === 0 || (!sure && count < 2)) return;
    if (/['’]s$/.test(words.slice(0, end))) end -= 2;
    const after = text.slice(start + end);
    if (MEDICINE.test(after) || PLACE.test(after) || PLACE.test(words.slice(parts[0]![0].length))) return;
    if (/\b(?:Lake|Mount|Fort|Saint|St\.?|Port)\s+$/.test(text.slice(0, start))) return;
    if (found.some((f) => start < f.end && start + end > f.start)) return;
    found.push({ start, end: start + end });
  };
  const each = (pattern: string, flags: string, use: (m: RegExpMatchArray) => void) => { for (const m of text.matchAll(new RegExp(pattern, flags))) use(m); };

  // "Whitcomb, John" and "WHITCOMB, JOHN": the family name comes first.
  each(`(?<![\\p{L}\\d])(?:${WORD}),\\s+(${WORD})(?:\\s+[A-Z]\\.?(?![\\p{L}\\d]))?(?![\\p{L}\\d])`, "gu", (m) => {
    const family = m[0].slice(0, m[0].indexOf(","));
    const announced = /(?:^|\n)\s*$|\b(?:name|patient|pt)\s*[:#-]\s*$/i.test(text.slice(0, m.index));
    if (!announced || NOT_SURNAME.test(family) || NOT_SURNAME.test(m[1]!)) return;
    // At the start of a line a comma proves nothing: "Diabetes, Asthma". After "Patient:" it does.
    if (/[:#-]\s*$/.test(text.slice(0, m.index)) || (FIRST.has(title(m[1]!)) && !FIRST.has(title(family)))) found.push({ start: m.index!, end: m.index! + m[0].length });
  });
  // "Patient: Mary O'Connell", "pt John W.", "Name: ...": the word announces the name.
  each(`(?<=(?:^|[^\\p{L}])(?:(?:[Pp]atient|PATIENT|[Pp]t|PT)(?:\\s+[Nn]ame|\\s+NAME)?|[Nn]ame|NAME|[Cc]lient)\\s*[:#-]\\s*)(?:${WORD})${SURNAME}`, "gu", (m) => {
    const first = m[0].split(/[\s,]/)[0]!;
    add(m.index!, m[0], FIRST.has(title(first)) && !UNSURE.has(title(first)));
  });
  // "The patient, Desmond, 54M", "my patient Desmond (54M)", "patient is Bartholomew Quist".
  each(`(?<=\\b[Pp]atient(?:,|\\s+is|\\s+named)?\\s+)(?:${WORD})${SURNAME}`, "gu", (m) => {
    const alone = !/\s/.test(m[0]);
    if (!alone || /^\s*[,(]/.test(text.slice(m.index! + m[0].length))) add(m.index!, m[0], alone);
  });
  // "Pt J. Smith", "patient M. K. Lee", "J. Smith, 45M": an initial, then a family name.
  each(`(?<=\\b(?:[Pp]atient|PATIENT|[Pp]t|PT)(?:,|\\s+is|\\s*[:#-])?\\s+)(?:[A-Z]\\.\\s?){1,2}(?:${WORD})(?![\\p{L}\\d])`, "gu", (m) => { if (!clinical(m[0])) found.push({ start: m.index!, end: m.index! + m[0].length }); });
  each(`(?<=^|[.!?]\\s+|\\n)(?:[A-Z]\\.\\s?){1,2}(?:${WORD})(?=,?\\s+(?:is\\s+an?\\s+)?\\(?\\d{1,3}(?:[\\s-]?(?:year|yo\\b|y/o|[MF]\\b)))`, "gu", (m) => { if (!clinical(m[0])) found.push({ start: m.index!, end: m.index! + m[0].length }); });
  // "My patient Desmond has gout."
  each(`(?<=\\b(?:[Mm]y|[Oo]ur)\\s+(?:patient|pt)\\s+)(?!(?:[A-Z]{2,}|History|Education|Information|Consent|Care|Safety|Population)\\b)(?:${WORD})(?=\\s+(?:has|had|is|was|came|reports?|presents?|presented|says|takes|denies|developed|started)\\b)`, "gu", (m) => { if (!clinical(m[0])) add(m.index!, m[0], true); });
  // "Nguyen Van An, 45M", "Ana Lucia Gonzalez": two to four capital words, one of them a common family name.
  each(`(?<![\\p{L}\\d-])(?:${WORD})(?:[ ](?:${WORD})){1,3}(?![\\p{L}\\d-])`, "gu", (m) => {
    const words = [...m[0].matchAll(/\S+/g)], last = words.findLastIndex((w) => FAMILY.test(title(w[0]))), first = words.findIndex((w) => FAMILY.test(title(w[0])));
    if (first < 0 || clinical(m[0]) || MEDICINE.test(m[0].slice(words[last]!.index + words[last]![0].length))) return;
    // "Nguyen Van An": the family name opens. "Yesterday Ana Gonzalez": it closes, after one first name or two.
    const from = first === 0 ? 0 : Math.max(0, last - 1);
    add(m.index! + words[from]!.index, m[0].slice(words[from]!.index), false);
  });
  // "saw maria gonzalez today", "pt maria is well": no capitals, so only after a word that announces a person.
  each(`(?<=\\b(?:[Ss]aw|[Ss]een|[Mm]et|[Cc]alled|named|[Pp]atient|[Pp]t|wife|husband|son|daughter|mother|father|brother|sister|friend|partner):?\\s+)(\\p{Ll}{3,})(?:\\s+(\\p{Ll}[\\p{Ll}'’-]{2,}))?(?![\\p{L}\\d])`, "gu", (m) => {
    if (!plainName(m[1]!)) return;
    const after = text.slice(m.index! + m[0].length), family = m[2] && !NOT_FAMILY.test(m[2]) && /^\s*(?:[,.;(]|$|\d|(?:today|yesterday|is|was|has|had|again|who|for|with|in|on)\b)/.test(after);
    const end = m.index! + (family ? m[0].length : m[1]!.length);
    if (!found.some((f) => m.index! < f.end && end > f.start)) found.push({ start: m.index!, end });
  });
  // "Tenzin Dorje is a 41-year-old", "john smith, 45M": two words, then an age. One word could be a job.
  each(`(?<=^|[.!?]\\s+|\\n)(\\p{L}[\\p{L}'’-]+)\\s+(\\p{L}[\\p{L}'’-]+)(?=,?\\s+(?:is\\s+an?\\s+)?\\(?\\d{1,3}(?:[\\s-]?(?:year|yo\\b|y/o|[MF]\\b)|,))`, "gu", (m) => {
    const upper = /^\p{Lu}/u.test(m[1]!) && /^\p{Lu}/u.test(m[2]!), known = FIRST.has(title(m[1]![0]!.toUpperCase() + m[1]!.slice(1)));
    if (known || (upper && !clinical(m[0]))) add(m.index!, m[0], false);
  });
  // "Grace, 62, has COPD."
  each(`(?<=^|[.!?]\\s+|\\n)(?:${WORD})(?=,?\\s+\\(?\\d{1,3}(?:[MF]\\b|,|\\)|\\s?yo\\b))`, "gu", (m) => { if (FIRST.has(title(m[0])) || UNSURE.has(title(m[0]))) add(m.index!, m[0], true); });
  // "his wife Karen", "her brother Kwame Mensah".
  each(`(?<=\\b(?:wife|husband|spouse|partner|fianc[eé]e?|girlfriend|boyfriend|son|daughter|mother|father|mom|dad|brother|sister|twin|aunt|uncle|cousin|niece|nephew|grandmother|grandfather|grandson|granddaughter|neighbor|roommate|friend|caregiver|boss|coach|colleague),?\\s+)(?:${WORD})${SURNAME}`, "gu", (m) => {
    if (/^(?:[A-Z]{2,}|.{1,2})$/.test(m[0].split(/\s/)[0]!) && !FIRST.has(title(m[0].split(/\s/)[0]!))) return;
    add(m.index!, m[0], true);
  });
  // "Sarah Klein, NP".
  each(`(?<![\\p{L}\\d])(?:${WORD})(?:\\s+[A-Z]\\.?)?\\s+(?:${WORD})(?=,?\\s+(?:MD|DO|NP|PA|PA-C|RN|LPN|PhD|PharmD|DPT|LCSW|FNP|CRNA)\\b)`, "gu", (m) => add(m.index!, m[0], true));
  // Any common first name, with the family name if there is one. "ANA" and "SAM" alone are tests, "Martin-Gruber" is an artery.
  each(`(?<![\\p{L}\\d.@/-])(${WORD})(?![\\p{L}\\d])${SURNAME}`, "gu", (m) => {
    // The first name may be the second capital word: "Yesterday Karen called".
    const words = [...m[0].matchAll(/\S+/g)];
    for (const word of words) {
      const name = title(word[0]);
      if (!FIRST.has(name) && !UNSURE.has(name)) continue;
      const start = m.index! + word.index;
      // "Ben & Jerry's" is a company: the finder reads it.
      if (!/^\s*&/.test(text.slice(start + word[0].length))) add(start, m[0].slice(word.index), !UNSURE.has(name) && (/^(?:Jean|Marie|Anne|Mary)-\p{Lu}\p{Ll}/u.test(word[0]) || !/^[A-Z]{2,}$|-/.test(word[0])));
      break;
    }
  });
  return found.sort((a, b) => a.start - b.start);
}

/** The other places where a hidden name comes back: "Desmond takes warfarin", "Barnett's INR". */
export function findAgain(text: string, names: string[]): Found[] {
  const words = new Set(names.flatMap((name) => name.match(/\p{Lu}[\p{L}'’-]{2,}/gu) ?? []).map((word) => word.replace(/['’]s$/, ""))
    .filter((word) => !UNSURE.has(title(word)) && !NOT_SURNAME.test(word) && !/^(?:Dr|Mrs|Miss|Prof|Nurse)$/.test(word)));
  const found: Found[] = [];
  for (const word of words) for (const m of text.matchAll(new RegExp(`(?<![\\p{L}\\d@.-])${word}(?![\\p{L}\\d-])`, "gu"))) {
    const end = m.index + word.length, after = text.slice(end);
    if (!MEDICINE.test(after) && !PLACE.test(after)) found.push({ start: m.index, end });
  }
  return found.sort((a, b) => a.start - b.start);
}
