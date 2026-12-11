/**
 * Exam dictation passages for StenoApp.
 * Covers SSC General, Court Legal, and Editorial categories at 80 WPM and 100 WPM.
 */

export type PassageCategory = "SSC General" | "Court Legal" | "Editorial";

export interface Passage {
  id: string;
  title: string;
  category: PassageCategory;
  wpm: 80 | 100;
  text: string;
}

export const PASSAGES: Passage[] = [
  {
    id: "ssc-general-80",
    title: "Parliamentary Address on Digital Infrastructure & Rural Connectivity",
    category: "SSC General",
    wpm: 80,
    text:
      "Mr. Speaker, Sir, I rise to place before this August House the progress achieved under the National Digital Connectivity Mission during the last financial year. " +
      "Over the past twelve months, our primary objective has been to bridge the persistent gap between urban centres and remote rural habitations through reliable high-speed optical fibre networks. " +
      "More than forty thousand gram panchayats have been connected with active broadband nodes, enabling local schools, primary health centres, and cooperative societies to access essential public services without undue delay. " +
      "Honourable members will appreciate that digital inclusion is not merely a matter of laying cables beneath the ground, but of empowering every citizen to participate in a transparent and accountable economy. " +
      "Through direct benefit transfers and paperless grievance redressal portals, leakages in welfare delivery have been substantially curtailed across several states. " +
      "At the same time, we remain mindful of the need to strengthen cybersecurity safeguards and train local youth in basic digital literacy so that no section of society is left behind as the nation moves forward.",
  },
  {
    id: "court-legal-100",
    title: "High Court Judgment on Natural Justice & Administrative Discretion",
    category: "Court Legal",
    wpm: 100,
    text:
      "Having heard the learned counsel appearing for the appellant as well as the learned standing counsel for the respondent State, and having perused the impugned order dated the fourteenth day of March, this Court is of the considered opinion that the present appeal merits interference on a short but fundamental question of law. " +
      "It is a settled principle of administrative jurisprudence that whenever a statutory authority exercises quasi-judicial powers affecting the civil rights or livelihood of a citizen, strict adherence to the principles of natural justice is mandatory and cannot be dispensed with on grounds of administrative convenience. " +
      "In the instant case, the record clearly reveals that neither a show-cause notice specifying the precise allegations nor an opportunity of personal hearing was afforded to the petitioner prior to the cancellation of the licence. " +
      "Mere reliance on an internal preliminary inquiry report, copy whereof was never supplied to the affected party, vitiates the entire decision-making process as being arbitrary and violative of Article Fourteen of the Constitution. " +
      "Accordingly, the impugned order is hereby quashed and set aside. The matter is remanded to the competent authority to pass a reasoned speaking order afresh within eight weeks, after granting due opportunity of hearing to all concerned parties, with no order as to costs.",
  },
  {
    id: "editorial-80",
    title: "Urban Heat Islands and Sustainable Municipal Planning",
    category: "Editorial",
    wpm: 80,
    text:
      "Each successive summer brings sharper reminders that Indian cities are warming faster than the surrounding countryside, turning dense concrete neighbourhoods into severe urban heat islands. " +
      "When asphalt roads, glass facades, and dark rooftops absorb solar radiation throughout the day and release it slowly after sunset, night-time temperatures remain dangerously high, depriving working families of essential physiological recovery. " +
      "Addressing this crisis requires moving beyond short-term emergency advisories toward structural changes in municipal planning. " +
      "Expanding tree canopy cover along arterial roads, reviving neglected urban water bodies, and mandating reflective cool-roof coatings on public buildings are proven, low-cost interventions that can lower ambient street temperatures by several degrees. " +
      "Equally important is protecting permeable open spaces from unregulated construction so that seasonal rainwater can recharge depleted aquifers rather than flooding low-lying streets. " +
      "Climate resilience at the city level is no longer an optional environmental luxury; it is an urgent public health necessity.",
  },
  {
    id: "ssc-general-editorial-100",
    title: "Skill Development, Manufacturing Competitiveness, and Youth Employment",
    category: "Editorial",
    wpm: 100,
    text:
      "As global supply chains undergo a structural realignment, developing economies face a rare window of opportunity to expand their share in high-value manufacturing and export-oriented services. " +
      "However, capital incentives and modern industrial corridors alone cannot sustain long-term competitiveness unless they are matched by a workforce equipped with industry-relevant technical skills. " +
      "For decades, a persistent mismatch between formal academic curricula and actual shop-floor requirements has forced enterprises to spend considerable time and resources retraining fresh graduates. " +
      "Bridging this divide demands deeper collaboration between polytechnic institutions, regional universities, and private sector associations to co-design apprenticeship modules that combine classroom theory with hands-on production experience. " +
      "Furthermore, special attention must be paid to emerging fields such as precision electronics, renewable energy maintenance, and automated logistics, where demand for certified technicians is growing rapidly. " +
      "If vocational education is accorded the same social dignity and institutional rigour as conventional degree programmes, the demographic dividend can be converted into durable economic prosperity and dignified employment for millions of young citizens.",
  },
];
