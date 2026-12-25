// The content model. Plain data only (no functions), so the same definition
// drives the database layer, validation, the public pages and the admin forms.
//
// Field types: text, textarea, number, boolean, date, select, multiselect, url, email, slug,
// tags, relation (relationTo, many), media (many), array (fields), blocks (blocks), group (fields).
// `localized: true` stores one value per language: { en: "...", ka: "..." }.
// `adminOnly: true` never leaves through the public pages.
// `roles: [...]` restricts who may change the field.
// `reserved` on a slug field names the set of words the slug may not be (see translit.isReservedSlug).

const L = (ka, en) => ({ ka, en });
const opt = (value, ka, en) => ({ value, label: L(ka, en) });

// Where a statement on the site comes from. Nothing here is confirmed by the client until staff say so.
export const BASES = [
  opt('client', 'კლიენტის დადასტურება', 'Confirmed by the client'),
  opt('company-site', 'კომპანიის გამოქვეყნებული საიტი', "The company's published site"),
  opt('external-source', 'გარე წყარო', 'External source'),
];

const verification = (extra = []) => ({
  name: 'verification', type: 'group', label: L('დადასტურება', 'Confirmation'), adminOnly: true,
  roles: ['owner', 'admin', 'editor'],
  fields: [
    { name: 'verified', type: 'boolean', label: L('კლიენტმა დაადასტურა', 'Confirmed by the client') },
    { name: 'verifiedOn', type: 'date', label: L('დადასტურების თარიღი', 'Confirmed on') },
    { name: 'basis', type: 'select', label: L('საფუძველი', 'Basis'), options: BASES },
    { name: 'sourceNote', type: 'textarea', label: L('წყარო და შენიშვნები (შიდა)', 'Source and notes (internal)'), max: 3000, help: L('საიტზე არასდროს ჩანს.', 'Never shown on the site.') },
    { name: 'reviewOn', type: 'date', label: L('გადახედვის თარიღი', 'Review on'), help: L('ამ დღეს ჩანაწერი გამოჩნდება "ყურადღება სჭირდება" სიაში.', 'On this day the record shows up under "Needs attention".') },
    ...extra,
  ],
});

const slugField = { name: 'slug', type: 'slug', label: L('მისამართი (slug)', 'Slug'), help: L('ლათინური ასოები, ციფრები და დეფისი. ცარიელი ველი ავტომატურად შეივსება.', 'Latin letters, digits and hyphens. Left empty, it is generated.') };
const orderField = { name: 'order', type: 'number', default: 0, min: 0, max: 100000, label: L('რიგი', 'Order'), help: L('პატარა რიცხვი პირველია.', 'The smaller number comes first.') };

export const PROJECT_ICONS = [
  opt('mountain', 'მთა', 'Mountain'),
  opt('building', 'შენობა', 'Building'),
  opt('lake', 'ტბა', 'Lake'),
  opt('land', 'მიწის ნაკვეთი', 'Land plot'),
  opt('industrial', 'სამრეწველო', 'Industrial'),
];

export const IMAGE_KINDS = [
  opt('visual', 'ვიზუალიზაცია', 'Project visual'),
  opt('archive', 'საარქივო ფოტო', 'Archive photograph'),
  opt('overview', 'ნაკვეთის ხედი', 'Site overview'),
  opt('still', 'ვიდეოკადრი', 'Video still'),
  opt('portrait', 'პორტრეტი', 'Portrait'),
];

export const collections = {
  projects: {
    slug: 'projects', group: 'content', icon: 'layers', prefix: 'pr', drafts: true, public: true,
    label: L('პროექტები', 'Projects'), singular: L('პროექტი', 'Project'),
    titleField: 'name', slugFrom: 'name', search: ['name', 'type', 'place', 'text', 'notes'],
    list: { columns: ['title', 'place', 'hero', 'order', 'verification.verified', 'status', 'translation', 'updatedAt'], sort: 'order' },
    filters: ['status', 'hero', 'verification.verified', 'translation'],
    tabs: [
      { key: 'main', label: L('ძირითადი', 'Main') },
      { key: 'images', label: L('ფოტოები', 'Images') },
      { key: 'detail', label: L('გაშლილი ხედი', 'Expanded view') },
      { key: 'verification', label: L('დადასტურება', 'Confirmation') },
    ],
    fields: [
      { name: 'name', type: 'text', localized: true, required: true, max: 80, tab: 'main', label: L('სახელი', 'Name') },
      { ...slugField, tab: 'main' },
      { name: 'type', type: 'text', localized: true, max: 60, tab: 'main', label: L('ტიპი', 'Type'), help: L('მაგალითად: სამთო კურორტი.', 'For example: Mountain resort.') },
      { name: 'place', type: 'text', localized: true, max: 80, tab: 'main', label: L('ადგილი', 'Place') },
      { name: 'text', type: 'textarea', localized: true, required: true, max: 700, tab: 'main', label: L('აღწერა', 'Description'), help: L('ჩანს პროექტების სიაში და გაშლილ ხედში.', 'Shown in the project list and in the expanded view.') },
      { name: 'icon', type: 'select', default: 'building', options: PROJECT_ICONS, tab: 'main', label: L('ხატულა სიაში', 'Icon in the list') },
      { ...orderField, tab: 'main' },

      { name: 'image', type: 'media', required: true, tab: 'images', label: L('მთავარი სურათი', 'Main image'), help: L('alt ტექსტი, სურათის სახე და ფოკუსის წერტილი იცვლება თავად სურათის ჩანაწერში (მედია).', 'The alt text, the kind of image and its focus point are edited on the image itself (Media).') },
      { name: 'hero', type: 'boolean', index: true, tab: 'images', label: L('ჩანს მთავარ გალერეაში', 'Shown in the opening gallery'), help: L('მთავარი გვერდის ზედა გალერეა. გამოიყენეთ დიდი, ჰორიზონტალური სურათი.', 'The gallery at the top of the page. Use a large landscape image.') },
      { name: 'frames', type: 'media', many: true, tab: 'images', label: L('დამატებითი სურათები', 'More images'), help: L('ჩანს მხოლოდ პროექტის გაშლილ ხედში.', 'Shown only in the expanded view of the project.') },

      { name: 'notes', type: 'textarea', localized: true, max: 1500, tab: 'detail', label: L('ვრცელი შენიშვნები', 'Longer notes') },
      { name: 'links', type: 'array', tab: 'detail', label: L('წყაროს ბმულები', 'Source links'), itemLabel: 'label', maxItems: 6, fields: [
        { name: 'label', type: 'text', localized: true, required: true, max: 60, label: L('წარწერა', 'Label') },
        { name: 'url', type: 'url', required: true, label: L('ბმული', 'Link') },
      ] },

      { ...verification(), tab: 'verification' },
    ],
  },

  records: {
    slug: 'records', group: 'content', icon: 'history', prefix: 'rc', drafts: true, public: true,
    label: L('ქრონიკა', 'Chronology'), singular: L('ჩანაწერი', 'Entry'),
    titleField: 'title', search: ['title', 'body', 'year', 'source'],
    list: { columns: ['title', 'year', 'source', 'order', 'verification.verified', 'status', 'translation', 'updatedAt'], sort: 'order' },
    filters: ['status', 'verification.verified', 'translation'],
    tabs: [{ key: 'main', label: L('ძირითადი', 'Main') }, { key: 'verification', label: L('დადასტურება', 'Confirmation') }],
    fields: [
      { name: 'year', type: 'text', required: true, max: 12, tab: 'main', label: L('წელი', 'Year'), help: L('ისე, როგორც საიტზე გამოჩნდება, მაგალითად 2007.', 'As it should appear on the site, for example 2007.') },
      { name: 'title', type: 'text', localized: true, required: true, max: 120, tab: 'main', label: L('სათაური', 'Title') },
      { name: 'body', type: 'textarea', localized: true, required: true, max: 900, tab: 'main', label: L('ტექსტი', 'Text') },
      { name: 'source', type: 'text', max: 60, tab: 'main', label: L('წყაროს სახელი', 'Source name'), help: L('ბმულის წარწერა, მაგალითად Civil.ge.', 'The label of the link, for example Civil.ge.') },
      { name: 'url', type: 'url', tab: 'main', label: L('წყაროს ბმული', 'Source link') },
      { ...orderField, tab: 'main' },
      { ...verification(), tab: 'verification' },
    ],
  },

  people: {
    slug: 'people', group: 'content', icon: 'users', prefix: 'pe', drafts: true, public: true,
    label: L('გუნდი', 'Team'), singular: L('გუნდის წევრი', 'Team member'),
    titleField: 'name', search: ['name', 'title'],
    list: { columns: ['title', 'order', 'verification.verified', 'status', 'translation', 'updatedAt'], sort: 'order' },
    filters: ['status', 'verification.verified', 'translation'],
    tabs: [{ key: 'main', label: L('ძირითადი', 'Main') }, { key: 'verification', label: L('დადასტურება', 'Confirmation') }],
    fields: [
      { name: 'name', type: 'text', localized: true, required: true, max: 80, tab: 'main', label: L('სახელი და გვარი', 'Name') },
      { name: 'title', type: 'text', localized: true, max: 160, tab: 'main', label: L('თანამდებობა ან შენიშვნა', 'Position or note') },
      { name: 'photo', type: 'media', tab: 'main', label: L('ფოტო', 'Photo') },
      { ...orderField, tab: 'main' },
      { ...verification(), tab: 'verification' },
    ],
  },

  media: {
    slug: 'media', group: 'media', icon: 'photo', prefix: 'md', drafts: false, public: false,
    label: L('მედია', 'Media'), singular: L('ფაილი', 'File'),
    titleField: 'filename', search: ['filename', 'alt', 'credit'],
    list: { columns: ['title', 'alt', 'decorative', 'kind', 'rightsCleared', 'updatedAt'], sort: '-updatedAt' },
    filters: ['kind', 'rightsCleared', 'noAlt', 'translation'],
    tabs: [{ key: 'main', label: L('სურათი', 'Image') }, { key: 'rights', label: L('უფლებები', 'Rights') }],
    fields: [
      { name: 'filename', type: 'text', readOnly: true, tab: 'main', label: L('ფაილი', 'File') },
      { name: 'url', type: 'text', readOnly: true, tab: 'main', label: L('მისამართი', 'URL') },
      { name: 'mime', type: 'text', readOnly: true, tab: 'main', label: L('ტიპი', 'Type') },
      { name: 'size', type: 'number', readOnly: true, tab: 'main', label: L('ზომა (ბაიტი)', 'Size (bytes)') },
      { name: 'width', type: 'number', readOnly: true, tab: 'main', label: L('სიგანე', 'Width') },
      { name: 'height', type: 'number', readOnly: true, tab: 'main', label: L('სიმაღლე', 'Height') },
      { name: 'smallUrl', type: 'text', readOnly: true, tab: 'main', label: L('პატარა ვერსია (ტელეფონისთვის)', 'Small version (for phones)') },
      { name: 'smallWidth', type: 'number', readOnly: true, tab: 'main', label: L('პატარა ვერსიის სიგანე', 'Width of the small version') },
      { name: 'alt', type: 'text', localized: true, max: 200, tab: 'main', label: L('alt ტექსტი', 'Alt text'), help: L('რას ხედავს ადამიანი სურათზე. სავალდებულოა, თუ სურათი დეკორატიული არ არის.', 'What a person sees in the image. Required unless the image is decorative.') },
      { name: 'decorative', type: 'boolean', tab: 'main', label: L('დეკორატიულია', 'Decorative'), help: L('მაგალითად გუნდის წევრის ფოტო, რომლის გვერდით სახელი წერია.', 'For example a team photo that stands next to the person\'s name.') },
      { name: 'kind', type: 'select', options: IMAGE_KINDS, index: true, tab: 'main', label: L('სურათის სახე', 'Kind of image'), help: L('ჩანს სურათის კუთხეში. ვიზუალიზაცია და ფოტო ერთმანეთში არ უნდა აირიოს.', 'Shown in the corner of the image. A rendering must not pass for a photograph.') },
      { name: 'focusX', type: 'number', min: 0, max: 100, tab: 'main', label: L('ფოკუსი ჰორიზონტალურად (%)', 'Focus, horizontal (%)'), help: L('რომელი ნაწილი დარჩეს ხილული, როცა სურათი იჭრება. ცარიელი ველი ნიშნავს ცენტრს.', 'Which part stays visible when the image is cropped. Empty means the centre.') },
      { name: 'focusY', type: 'number', min: 0, max: 100, tab: 'main', label: L('ფოკუსი ვერტიკალურად (%)', 'Focus, vertical (%)') },
      { name: 'credit', type: 'text', max: 120, tab: 'rights', label: L('ავტორი', 'Credit') },
      { name: 'rightsCleared', type: 'boolean', index: true, adminOnly: true, roles: ['owner', 'admin', 'editor'], tab: 'rights', label: L('გამოყენების უფლება დადასტურებულია', 'Right to use is confirmed'), help: L('მონიშნეთ მხოლოდ წერილობითი თანხმობის შემდეგ.', 'Tick only once written permission is in hand.') },
      { name: 'license', type: 'textarea', max: 600, adminOnly: true, tab: 'rights', label: L('ლიცენზია და პირობები (შიდა)', 'Licence and terms (internal)') },
      { name: 'sourceUrl', type: 'url', adminOnly: true, tab: 'rights', label: L('წყაროს ბმული (შიდა)', 'Source URL (internal)') },
    ],
  },

  redirects: {
    slug: 'redirects', group: 'structure', icon: 'redirect', prefix: 'rd', drafts: false, public: false,
    label: L('გადამისამართებები', 'Redirects'), singular: L('გადამისამართება', 'Redirect'),
    titleField: 'from', search: ['from', 'to'], roles: { write: ['owner', 'admin'] },
    list: { columns: ['title', 'to', 'code', 'updatedAt'], sort: '-updatedAt' },
    filters: [],
    fields: [
      { name: 'from', type: 'text', required: true, max: 300, pattern: '^/', unique: true, label: L('საიდან', 'From'), help: L('ძველი მისამართი, იწყება "/"-ით.', 'The old path, starting with "/".') },
      { name: 'to', type: 'text', required: true, max: 300, label: L('სად', 'To') },
      { name: 'code', type: 'select', default: '301', label: L('კოდი', 'Code'), options: [opt('301', '301 მუდმივი', '301 permanent'), opt('302', '302 დროებითი', '302 temporary')] },
      { name: 'note', type: 'textarea', max: 400, label: L('შენიშვნა (შიდა)', 'Note (internal)') },
    ],
  },
};

export const globals = {
  company: {
    slug: 'company', group: 'content', icon: 'home',
    label: L('საიტის ტექსტები', 'Page content'), roles: { write: ['owner', 'admin', 'editor'] },
    tabs: [
      { key: 'hero', label: L('ზედა ნაწილი', 'Opening') },
      { key: 'company', label: L('კომპანია', 'Company') },
      { key: 'sections', label: L('სექციების სათაურები', 'Section headings') },
      { key: 'team', label: L('გუნდი', 'Team') },
      { key: 'contact', label: L('კონტაქტი', 'Contact') },
    ],
    fields: [
      { name: 'name', type: 'text', localized: true, required: true, max: 120, tab: 'hero', label: L('კომპანიის სრული სახელი', 'Full company name') },
      { name: 'sector', type: 'text', localized: true, max: 80, tab: 'hero', label: L('ზედა წარწერა', 'Small line above the title') },
      { name: 'heroTitle', type: 'textarea', localized: true, required: true, max: 200, tab: 'hero', label: L('მთავარი სათაური', 'Main heading'), help: L('ყოველი სტრიქონი ცალკე ხაზია. *ვარსკვლავებს* შორის ჩასმული სიტყვა დახრილად იწერება. ბოლო ხაზს ქვეშ ხაზი აქვს.', 'Every row is its own line. A word between *asterisks* is set in italics. The last line is underlined.') },
      { name: 'intro', type: 'textarea', localized: true, required: true, max: 400, tab: 'company', label: L('შესავალი', 'Lead') },
      { name: 'history', type: 'textarea', localized: true, max: 900, tab: 'company', label: L('ისტორია', 'History') },
      { name: 'partners', type: 'textarea', localized: true, max: 900, tab: 'company', label: L('პარტნიორები და პორტფელი', 'Partners and portfolio') },
      { name: 'recordsTitle', type: 'text', localized: true, required: true, max: 80, tab: 'sections', label: L('ქრონიკის სათაური', 'Chronology heading') },
      { name: 'recordsNote', type: 'textarea', localized: true, max: 300, tab: 'sections', label: L('ქრონიკის შენიშვნა', 'Chronology note') },
      { name: 'projectsTitle', type: 'text', localized: true, required: true, max: 80, tab: 'sections', label: L('პროექტების სათაური', 'Projects heading') },
      { name: 'projectsNote', type: 'textarea', localized: true, max: 300, tab: 'sections', label: L('პროექტების შენიშვნა', 'Projects note') },
      { name: 'teamLead', type: 'text', localized: true, max: 120, tab: 'team', label: L('გუნდის სათაური', 'Team heading') },
      { name: 'teamNote', type: 'textarea', localized: true, max: 500, tab: 'team', label: L('გუნდის შენიშვნა', 'Team note') },
      { name: 'email', type: 'email', required: true, tab: 'contact', label: L('ელფოსტა', 'Email'), help: L('ჩანს საიტზე და წერილის ფორმა ამ მისამართზე ამზადებს წერილს.', 'Shown on the site; the letter form prepares its draft for this address.') },
      { name: 'address', type: 'text', localized: true, max: 200, tab: 'contact', label: L('მისამართი', 'Address') },
      { name: 'contactNote', type: 'text', localized: true, max: 200, tab: 'contact', label: L('კონტაქტის აღწერა (ეკრანის წამკითხველისთვის)', 'Contact note (for screen readers)') },
      { name: 'footerNote', type: 'text', localized: true, max: 240, tab: 'contact', label: L('ქვედა სტრიქონი', 'Bottom line'), help: L('ამჟამად აქ წერია, რომ ეს სამუშაო ვერსიაა.', 'At present it says that this is a draft for review.') },
    ],
  },

  seo: {
    slug: 'seo', group: 'structure', icon: 'search',
    label: L('SEO და გაზიარება', 'Search and sharing'), roles: { write: ['owner', 'admin', 'editor'] },
    tabs: [
      { key: 'main', label: L('ძიება', 'Search') },
      { key: 'share', label: L('გაზიარება', 'Sharing') },
      { key: 'org', label: L('ორგანიზაციის მონაცემები', 'Organisation data') },
      { key: 'index', label: L('ინდექსაცია', 'Indexing') },
    ],
    fields: [
      { name: 'title', type: 'text', localized: true, required: true, max: 70, tab: 'main', label: L('გვერდის სათაური (title)', 'Page title'), help: L('ჩანს ბრაუზერის ჩანართზე და ძიების შედეგში. 60 სიმბოლომდე უკეთესია.', 'Shown on the browser tab and in search results. Up to 60 characters reads best.') },
      { name: 'description', type: 'textarea', localized: true, max: 200, tab: 'main', label: L('აღწერა (meta description)', 'Meta description'), help: L('70-დან 160 სიმბოლომდე. ცარიელი ველი იყენებს შესავალ ტექსტს.', '70 to 160 characters. Left empty, the lead text is used.') },
      { name: 'siteName', type: 'text', required: true, max: 60, default: 'GRDC', tab: 'share', label: L('საიტის სახელი გაზიარებისას', 'Site name when shared') },
      { name: 'shareImage', type: 'media', tab: 'share', label: L('გაზიარების სურათი', 'Sharing image'), help: L('რეკომენდებულია 1200 × 630. ცარიელი ველი იყენებს მთავარი გალერეის პირველ სურათს.', '1200 × 630 is recommended. Left empty, the first image of the opening gallery is used.') },
      { name: 'shareTitle', type: 'text', localized: true, max: 90, translationOptional: true, tab: 'share', label: L('სათაური გაზიარებისას', 'Title when shared'), help: L('ცარიელი ველი იყენებს გვერდის სათაურს.', 'Left empty, the page title is used.') },
      { name: 'shareDescription', type: 'textarea', localized: true, max: 200, translationOptional: true, tab: 'share', label: L('აღწერა გაზიარებისას', 'Description when shared') },
      { name: 'organizationConfirmed', type: 'boolean', roles: ['owner', 'admin'], tab: 'org', label: L('ორგანიზაციის მონაცემები დადასტურებულია', 'Organisation data is confirmed'), help: L('სანამ გამორთულია, საძიებო სისტემებს სტრუქტურირებული მონაცემით გადაეცემა მხოლოდ საიტის სახელი და მისამართი. ჩართვის შემდეგ ემატება კომპანიის სახელი, ელფოსტა და მისამართი განყოფილებიდან „საიტის ტექსტები“.', 'While off, search engines receive only the site name and address as structured data. Once on, the company name, email and address from "Page content" are added.') },
      { name: 'legalName', type: 'text', max: 160, tab: 'org', label: L('იურიდიული სახელი', 'Legal name'), help: L('შეავსეთ მხოლოდ დადასტურებული მონაცემით.', 'Fill in only with confirmed data.') },
      { name: 'foundingYear', type: 'text', max: 4, pattern: '^(19|20)\\d{2}$', tab: 'org', label: L('დაფუძნების წელი', 'Founding year'), help: L('წყაროებში ორი სხვადასხვა წელია (2003 და 2004). დატოვეთ ცარიელი დადასტურებამდე.', 'The sources give two different years (2003 and 2004). Leave empty until confirmed.') },
      { name: 'streetAddress', type: 'text', localized: true, max: 120, tab: 'org', label: L('ქუჩა და ნომერი', 'Street and number') },
      { name: 'locality', type: 'text', localized: true, max: 60, tab: 'org', label: L('ქალაქი', 'City') },
      { name: 'postalCode', type: 'text', max: 12, tab: 'org', label: L('საფოსტო ინდექსი', 'Postal code') },
      { name: 'country', type: 'text', max: 2, pattern: '^[A-Z]{2}$', tab: 'org', label: L('ქვეყნის კოდი', 'Country code'), help: L('ორი ასო, მაგალითად GE.', 'Two letters, for example GE.') },
      { name: 'sameAs', type: 'array', tab: 'org', label: L('ოფიციალური პროფილები', 'Official profiles'), itemLabel: 'url', maxItems: 8, help: L('მხოლოდ კომპანიის საკუთარი გვერდები სხვა საიტებზე.', "Only the company's own pages on other sites."), fields: [
        { name: 'url', type: 'url', required: true, label: L('ბმული', 'Link') },
      ] },
      { name: 'indexing', type: 'boolean', roles: ['owner', 'admin'], tab: 'index', label: L('საძიებო სისტემებს ეძლევათ ინდექსაციის უფლება', 'Search engines may index the site'), help: L('მოქმედებს მხოლოდ რეალურ მისამართზე. სანამ გამორთულია, საიტი ამბობს noindex-ს და robots.txt კრძალავს ყველაფერს.', 'Takes effect only on the real address. While off, the site says noindex and robots.txt disallows everything.') },
      { name: 'googleVerification', type: 'text', max: 100, pattern: '^[A-Za-z0-9_-]{10,100}$', roles: ['owner', 'admin'], tab: 'index', label: L('Google Search Console-ის კოდი', 'Google Search Console token'), help: L('მხოლოდ content მნიშვნელობა. ცარიელი ველი ტეგს არ ამატებს.', 'The content value only. Left empty, no tag is added.') },
    ],
  },

  settings: {
    slug: 'settings', group: 'system', icon: 'gear',
    label: L('პარამეტრები', 'Settings'), roles: { write: ['owner', 'admin'] },
    fields: [
      { name: 'editorCanPublish', type: 'boolean', default: true, label: L('Editor თავად აქვეყნებს', 'Editors may publish') },
      { name: 'translatorCanPublish', type: 'boolean', default: false, label: L('Translator თავად აქვეყნებს', 'Translators may publish') },
      { name: 'verificationStaleMonths', type: 'number', default: 12, min: 1, max: 60, label: L('დადასტურება ძველდება (თვე)', 'Confirmation goes stale after (months)') },
    ],
  },
};

export const sidebar = [
  { key: 'content', label: L('კონტენტი', 'Content') },
  { key: 'media', label: L('მედია', 'Media') },
  { key: 'structure', label: L('სტრუქტურა', 'Structure') },
  { key: 'system', label: L('სისტემა', 'System') },
];

// Public URL per language. The site is one page; its sections are anchors on it.
export const routes = {
  home: (l) => `/${l}`,
};

export const SECTIONS = ['company', 'projects', 'team', 'contact'];
