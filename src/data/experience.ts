/* Experience & profile — the Read Me intro, socials, the About Me blurb and
   the full work-experience history. */

// (480 px: it shows at 240 at most, so that's sharp on a 2× screen)
import pfp from '../assets/portraits/pfp-480.webp';
import portrait3 from '../assets/portraits/portrait3.webp';
import portrait4 from '../assets/portraits/portrait4.webp';
import portrait5 from '../assets/portraits/portrait5.webp';
import portrait6 from '../assets/portraits/portrait6.webp';
import portrait7 from '../assets/portraits/portrait7.webp';
import portrait8 from '../assets/portraits/portrait8.webp';
import azuki1 from '../assets/experiencepics/azuki/azuki1.webp';
import azuki2 from '../assets/experiencepics/azuki/azuki2.webp';
import ibm12 from '../assets/experiencepics/ibm1/ibm12.webp';
import ibm13 from '../assets/experiencepics/ibm1/ibm13.webp';
import ibm14 from '../assets/experiencepics/ibm1/ibm14.webp';
import ibm21 from '../assets/experiencepics/ibm2/ibm21.webp';
import ibm22 from '../assets/experiencepics/ibm2/ibm22.webp';
import ibm23 from '../assets/experiencepics/ibm2/ibm23.webp';
import mercorLogo from '../assets/experiencepics/mercor/mercor.png';
import endeavorLogo from '../assets/experiencepics/endeavor/endeavor.png';
import ibmLogo from '../assets/experiencepics/ibm/ibm.svg';
import azukiLogo from '../assets/experiencepics/azuki/azuki-logo.png';

import type { ImageItem, LinkItem } from './types';

export type ExperienceItem = {
  role: string;
  org: string;
  location: string;
  dates: string;
  url: string;
  bullets: string[];
  /** Company logo shown inline beside the org name */
  logo?: string;
  images?: ImageItem[];
};

/* --- Intro (Read Me window) ---------------------------------------------- */

export const intro = {
  heading: "Hi, I'm Andy.",
  body:
    "I'm a Member of Technical Staff at Mercor, on the Applied AI and " +
    'Forward Deployed Engineering team, and I graduated from Carnegie ' +
    "Mellon in 2026. Lately I'm most excited about reinforcement learning " +
    'and post-training.',
  portrait: pfp,
};

export const socials: LinkItem[] = [
  { name: 'GitHub', url: 'https://github.com/ayzxu' },
  { name: 'LinkedIn', url: 'https://www.linkedin.com/in/ayzxu/' },
  { name: 'Email', url: 'mailto:andyxu.sanjose@gmail.com' },
];

/* --- About window -------------------------------------------------------- */

export const about = {
  portraits: [
    { src: portrait5, alt: 'Graduation day at Carnegie Mellon, May 2026' },
    { src: portrait6, alt: 'China, May 2026' },
    { src: portrait4, alt: 'New York City, October 2025' },
    { src: portrait3, alt: 'Me and my scooter, September 2025' },
    { src: portrait7, alt: 'Bamboo grove in Japan, March 2025' },
    { src: portrait8, alt: 'Yakitori night in Japan, March 2025' },
  ],
  background:
    'I grew up in the Bay Area, California, and attended Lynbrook High School. ' +
    'I graduated from Carnegie Mellon University in May 2026 with a degree in ' +
    'Business and a minor in Computer Science. I also scootered around campus, ' +
    'so there\u2019s that.',
};

export const experience: ExperienceItem[] = [
  {
    role: 'Member of Technical Staff',
    org: 'Mercor',
    location: 'San Francisco, CA',
    dates: 'Jul 2026 - Present',
    url: 'https://mercor.com',
    logo: mercorLogo,
    bullets: [
      'Collaborating with frontier labs on RL environments',
      'Building platforms for expert tasking',
      'Building custom pipelines for synthetic task generation',
      'Deploying custom solutions for data acquisition and data anonymization',
    ],
  },
  {
    role: 'Forward Deployed Engineer',
    org: 'Endeavor AI',
    location: 'San Francisco, CA',
    dates: 'Mar 2026 - Jun 2026',
    url: 'https://www.endeavor.ai',
    logo: endeavorLogo,
    bullets: [
      'Collaborated on customer-facing platform spanning 180+ API endpoints ' +
        '(FastAPI, React, PostgreSQL) with agentic Pinecone hybrid vector search',
      'Engineered async FastAPI middleware unifying legacy systems via ' +
        'Pydantic schemas',
      'Provisioned multi-environment AWS infrastructure with Terraform: ' +
        '8 Lambdas, Cognito, cross-region S3',
      'Built ERP write-back integrations for 3 vendors; automating daily data ' +
        'syncs via AWS Lambda',
      'Translated ambiguous client requirements into deployed feature flags ' +
        'through direct stakeholder collaboration',
    ],
  },
  {
    role: 'AI Engineer Intern',
    org: 'IBM',
    location: 'San Francisco, CA',
    dates: 'May 2025 - Aug 2025',
    url: 'https://www.ibm.com',
    logo: ibmLogo,
    bullets: [
      'Developed an intelligent document processing pipeline leveraging OCR, ' +
        'TensorFlow, and Granite-8B to cut processing costs by 80% and run ' +
        '2.5x faster than GPT baseline',
      'Created a semantic search pipeline and chatbot utilizing watsonx.ai, ' +
        'PyTorch, and Puppeteer for Minnesota Government',
      'Engineered full-stack automated recording summarization platform ' +
        'integrating watsonx.ai with Flask and ThreadPoolExecutor parallel ' +
        'processing, achieving 80% faster transcription and 90% time savings',
      'Built internal AI OneDrive document chat system using LangChain and ' +
        'vectorized Lucene database',
    ],
    images: [
      { src: ibm21, alt: 'Avey and Satvik!' },
      { src: ibm22, alt: 'Boat Cruise Event in SF' },
      { src: ibm23, alt: 'Ping Pong Tournament Champion' },
    ],
  },
  {
    role: 'Data and AI Specialist Intern',
    org: 'IBM',
    location: 'San Francisco, CA',
    dates: 'May 2024 - Aug 2024',
    url: 'https://www.ibm.com',
    logo: ibmLogo,
    bullets: [
      'Ensured client readiness for Data and AI infrastructure with technical ' +
        'solutions, reducing deployment time by 20%',
      "Prospected 10+ use cases and demos for IBM's watsonx.ai, watsonx.data, " +
        'and watsonx.gov in Python and SQL',
      'Built fullstack application with Node.js, HTML, and CSS for ' +
        'manipulating sales CSV files using Pandas in Python',
      'Constructed custom Excel spreadsheet with macros to assist sales team ' +
        'with 40+ clients',
    ],
    images: [
      { src: ibm12, alt: 'First day of work at IBM!' },
      { src: ibm13, alt: 'SF Giants Game with interns!' },
      { src: ibm14, alt: 'Escape Room with interns!' },
    ],
  },
  {
    role: 'Software Engineering and Marketing Intern',
    org: 'Chiru Labs (Azuki)',
    location: 'Los Angeles, CA',
    dates: 'Jun 2023 - Aug 2023',
    url: 'https://www.azuki.com',
    logo: azukiLogo,
    bullets: [
      'Built a client-facing website using React.js and a Python backend, ' +
        'improved UX with responsive animated UI',
      'Conducted web3 market research that identified 10+ key customer ' +
        'segments, resulting in a 15% increase in revenue',
    ],
    images: [
      { src: azuki1, alt: 'First day of work at Azuki!' },
      { src: azuki2, alt: 'The old office in LA' },
    ],
  },
];
