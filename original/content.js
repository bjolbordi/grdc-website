// Paired strings are [English, Georgian]. Historical sources are linked in the chronology.
const copy={
 skip:['Skip to content','შინაარსზე გადასვლა'],home:['GRDC home','მთავარი გვერდი'],menu:['Menu','მენიუ'],nav:['Main navigation','მთავარი მენიუ'],
 company:['Company','ჩვენ შესახებ'],projects:['Projects','პროექტები'],team:['Team','გუნდი'],contact:['Contact','კონტაქტი'],
 name:['Georgian Reconstruction and Development Company','საქართველოს რეკონსტრუქციისა და განვითარების კომპანია'],
 sector:['Real estate investment & development','ინვესტიციები და დეველოპმენტი'],
 explore:['Explore projects','პროექტების ნახვა'],gallery:['Selected project images','რჩეული პროექტების გალერეა'],prev:['Previous image','წინა სურათი'],next:['Next image','შემდეგი სურათი'],
 intro:['GRDC’s work in Georgia spans real estate investment, development and property management.','საქართველოში კომპანია GRDC უძრავ ქონებაში ინვესტირებას, დეველოპმენტსა და ქონების მართვას ეწევა.'],
 history:['GRDC traces its origins to a partnership between Georgian investors and Dutch financier Bob Meijer. The partners set out to attract international capital to Georgia’s commercial, residential and leisure developments.','კომპანიის ისტორია ქართველი ინვესტორებისა და ნიდერლანდელი ფინანსისტის, ბობ მეიჯერის, თანამშრომლობით დაიწყო. პარტნიორების მიზანი საქართველოში კომერციული, საცხოვრებელი და დასასვენებელი ობიექტების განვითარებისთვის უცხოური კაპიტალის მოზიდვა იყო.'],
 partners:['The company names EBRD, IFC, FMO and Citi among its past partners. Its published portfolio ranges from the shopping centre at Tbilisi’s railway station to mountain sites near Bakuriani.','კომპანიის ცნობით, მისი პარტნიორები სხვადასხვა დროს იყვნენ EBRD, IFC, FMO და Citi. მის მიერ გამოქვეყნებულ პორტფელში შედის როგორც თბილისის რკინიგზის სადგურის სავაჭრო ცენტრი, ისე ბაკურიანის მიმდებარე მთიანი ტერიტორიები.'],
 records:['Company history','კომპანიის ისტორია'],note:['Selected records and reports. Figures refer to the dates shown.','შერჩეული ცნობები და პუბლიკაციები. მონაცემები მითითებულ პერიოდს ეხება.'],
 index:['Project index','პროექტები'],scope:['From GRDC’s published portfolio. Current ownership and project status await confirmation.','პროექტები კომპანიის გამოქვეყნებული პორტფელიდან. მიმდინარე სტატუსი და საკუთრების საკითხები დასაზუსტებელია.'],
 management:['GRDC Management Company','მმართველი კომპანია'],teamNote:['GRDC’s website lists the following team members. Their current roles await confirmation.','ქვემოთ ჩამოთვლილი პირები კომპანიის ვებგვერდზე არიან წარმოდგენილი. მათი ამჟამინდელი თანამდებობები დასაზუსტებელია.'],
 address:['2 Station Square, 0112 Tbilisi, Georgia','ვაგზლის მოედანი 2, 0112 თბილისი, საქართველო'],
 contactNote:['Contact details as published by GRDC','საკონტაქტო ინფორმაცია კომპანიის ვებგვერდიდან'],
 review:['Draft for review. Information and image rights await confirmation.','სამუშაო ვერსია. ინფორმაცია და სურათების გამოყენების უფლებები დასადასტურებელია'],
 top:['Back to top','დასაწყისში დაბრუნება']
}
const email='info@grdc.ge'
const records=[
 ['2005','NCC','https://ncc.ge/welcome/green/index.html',
 ['Green Building','მწვანე შენობა'],
 ['NCC lists GRDC as the client for a 6,570 m² project at 6 Marjanishvili Street in Tbilisi, from November 2005 to March 2007.','კომპანია NCC მიუთითებს, რომ თბილისში, მარჯანიშვილის ქუჩის 6 ნომერში, 6 570 მ² ფართობის პროექტის დამკვეთი GRDC იყო. სამუშაოების პერიოდად მითითებულია 2005 წლის ნოემბრიდან 2007 წლის მარტამდე.']],
 ['2023','GRDC','https://www.grdc.ge/',
 ['Portfolio potential','პორტფელის პოტენციალი'],
 ['GRDC estimated that its sites could accommodate over two million square metres of office, retail, residential and industrial space. This estimate described potential construction, not completed floor area.','კომპანიის შეფასებით, მის მიწის ნაკვეთებზე შესაძლებელი იყო ორ მილიონ კვადრატულ მეტრზე მეტი საოფისე, სავაჭრო, საცხოვრებელი და სამრეწველო ფართობის მოწყობა. შეფასება შესაძლო მშენებლობას ეხებოდა და არა უკვე აშენებულ ფართობს.']],
 ['2026','BMG','https://bm.ge/en/news/tbilisi-central-renovation-project-to-be-completed-in-2027',
 ['Station renovation plans','სადგურის განახლების გეგმა'],
 ['In October 2026, BMG reported plans for GRDC to renovate Tbilisi Central, including passenger facilities. The reported target was 2027. Completion remains unverified.','2026 წლის ოქტომბერში BMG იუწყებოდა, რომ GRDC „თბილისი ცენტრალის“ განახლებას გეგმავდა. პროექტი მგზავრთა მომსახურების სივრცეებსაც მოიცავდა. სამუშაოების დასრულება 2027 წლისთვის იყო დაგეგმილი. ფაქტობრივი დასრულება დაუდასტურებელია.']]
]
const projects=[
 {file:'mitarbi',focus:'42% 49%',name:['Kokhta / Mitarbi','კოხტა / მიტარბი'],type:['Mountain resort','სამთო კურორტი'],place:['Bakuriani area','ბაკურიანის მიდამოები'],
 kind:['Project visual','ვიზუალიზაცია'],alt:['A row of mountain residences along a winding forest road','საცხოვრებელი სახლები ტყის დაკლაკნილი გზის გასწვრივ'],
 text:['GRDC describes a group of plots on Mount Kokhta and near the village of Mitarbi. The sites link two distinct locations in the mountains around Bakuriani, one on the ski slopes and the other by the village.','კომპანიის აღწერით, პროექტი ბაკურიანის მახლობლად მდებარე მიწის ნაკვეთებს აერთიანებს. მათი ნაწილი კოხტის მთაზე, სათხილამურო ტრასებთან მდებარეობს, ნაწილი კი სოფელ მიტარბთან.']},
 {file:'tbilisicentrali',focus:'48% 78%',name:['Tbilisi Central','თბილისი ცენტრალი'],type:['Retail & transport','ვაჭრობა და ტრანსპორტი'],place:['Station Square, Tbilisi','ვაგზლის მოედანი, თბილისი'],
 kind:['Archive photograph','საარქივო ფოტო'],alt:['The illuminated station and shopping centre at dusk','განათებული რკინიგზის სადგური და სავაჭრო ცენტრი შებინდებისას'],
 text:['The shopping centre shares a building with Tbilisi’s main railway station. Station Square connects intercity rail passengers with the metro and city buses, bringing everyday retail and regional travel together.','სავაჭრო ცენტრი თბილისის რკინიგზის ცენტრალური სადგურის შენობაშია განთავსებული. ვაგზლის მოედანზე მგზავრებს შეუძლიათ მატარებლიდან მეტროსა და საქალაქო ავტობუსებზე გადაჯდომა და სავაჭრო ცენტრით სარგებლობა.']},
 {file:'3',name:['Lisi Lake','ლისის ტბა'],type:['Lakeside land','ტბისპირა ტერიტორია'],place:['Tbilisi','თბილისი'],
 kind:['Project visual','ვიზუალიზაცია'],alt:['Illustrative aerial view of buildings around the lake','ტბის გარშემო განაშენიანების ხედი ზემოდან'],
 text:['GRDC places the site northwest of central Tbilisi, next to Saburtalo. Its description centres on the relationship between the surrounding residential land and the lake’s recreational area. The image illustrates a possible layout.','კომპანიის აღწერით, ტერიტორია საბურთალოსთან, თბილისის ცენტრიდან ლისის ტბის მიმართულებით მდებარეობს. ტბის დასასვენებელ სივრცეს საცხოვრებელი განაშენიანებისთვის განკუთვნილი მიწები აკრავს. სურათზე ნაჩვენებია განაშენიანების შესაძლო ვარიანტი.']},
 {file:'2',name:['Natakhtari','ნატახტარი'],type:['Land bank','მიწის ფონდი'],place:['Mtskheta area','მცხეთის მიდამოები'],
 kind:['Site overview','ნაკვეთის ხედი'],alt:['Land highlighted beside a highway interchange','გზების გადაკვეთასთან ფერით მონიშნული ნაკვეთი'],
 text:['Near the confluence of the Aragvi and Mtkvari rivers, the site lies at the junction of the highway connecting eastern and western Georgia and the Georgian Military Road. GRDC highlighted access to both transport corridors in its assessment.','ნაკვეთი არაგვისა და მტკვრის შესართავთან ახლოს, საქართველოს სამხედრო გზისა და ქვეყნის აღმოსავლეთისა და დასავლეთის დამაკავშირებელი მაგისტრალის გადაკვეთაზე მდებარეობს. GRDC ტერიტორიის შეფასებისას ორივე სატრანსპორტო დერეფანთან წვდომას უსვამდა ხაზს.']},
 {file:'AirportLands',name:['Airport Lands','აეროპორტის მიმდებარე მიწები'],type:['Industrial land','სამრეწველო მიწა'],place:['Tbilisi','თბილისი'],
 kind:['Site overview','ნაკვეთის ხედი'],alt:['Highlighted plots near the airport access road','მონიშნული ნაკვეთები აეროპორტის მისასვლელ გზასთან'],
 text:['GRDC proposed an international logistics hub on plots close to Tbilisi International Airport, citing road and rail access. Its project description gives no confirmed construction schedule.','თბილისის საერთაშორისო აეროპორტთან მდებარე ნაკვეთებზე GRDC საერთაშორისო ლოგისტიკური ცენტრის მოწყობას განიხილავდა. კომპანია საავტომობილო და სარკინიგზო კავშირებს აღნიშნავდა. პროექტის აღწერაში მშენებლობის ვადები მითითებული არ არის.']}
]
const people=[
 ['BobMeijer',['Bob Meijer','ბობ მეიჯერი'],['Listed as chair by GRDC','კომპანიის ვებგვერდზე მითითებულია თავმჯდომარედ']],
 ['LevanKaralashvili',['Levan Karalashvili','ლევან კარალაშვილი'],['English and Georgian titles differ','ინგლისურ და ქართულ ვერსიებში თანამდებობები განსხვავდება']],
 ['RuudVanHeel',['Ruud Van Heel','რუდ ვან ჰეელი'],['Finance title to be clarified','ფინანსური მიმართულებით თანამდებობა დასაზუსტებელია']]
]

Object.assign(copy,{
 view:['View project','პროექტის ნახვა'],close:['Close','დახურვა'],nextProject:['Next project','შემდეგი პროექტი'],
 source:['GRDC project archive','კომპანიის არქივი'],archive:['Undated GRDC material. Image rights and current project status await confirmation.','მასალა კომპანიის არქივიდანაა. თარიღი უცნობია. გამოსახულების გამოყენების უფლება და პროექტის სტატუსი დასაზუსტებელია.'],
 still:['Video still','ვიდეოკადრი'],detail:['Project notes','პროექტის შესახებ'],
 write:['Write to GRDC','მოგვწერეთ'],instructions:['All fields are required. Prepare a draft here, then send it from your email app.','შეავსეთ ყველა ველი. აქ მოამზადებთ წერილს, გაგზავნას კი თქვენი ელფოსტის აპიდან შეძლებთ.'],
 sender:['Your name','თქვენი სახელი'],reply:['Your email','თქვენი ელფოსტა'],message:['Message','შეტყობინება'],
 senderError:['Enter your name.','მიუთითეთ თქვენი სახელი.'],replyError:['Enter a valid email address, such as name@example.com.','მიუთითეთ სწორი მისამართი, მაგალითად name@example.com.'],messageError:['Write a message before preparing your draft.','წერილის მომზადებამდე ჩაწერეთ შეტყობინება.'],
 prepare:['Prepare email draft','წერილის მომზადება'],ready:['Draft ready. Nothing has been sent. Open your email app or copy the text below and email it to info@grdc.ge.','წერილი მზადაა. ჯერ არაფერი გაგზავნილა. გახსენით ელფოსტის აპი ან დააკოპირეთ ტექსტი და გაუგზავნეთ კომპანიას მისამართზე info@grdc.ge.'],
 draft:['Email draft','წერილის ტექსტი'],openMail:['Open email app','ელფოსტის აპის გახსნა'],subject:['Enquiry for GRDC','შეკითხვა კომპანიისთვის']
})
const projectArchive={
 mitarbi:{notes:['GRDC reported a combined area of 35 hectares across these plots. Its undated description places them in Borjomi Kharagauli National Park. The exact boundaries and the relationship to protected land need confirmation. The architectural image appears to be a rendering.','კომპანიის აღწერაში ნაკვეთების საერთო ფართობად 35 ჰექტარია მითითებული. აღწერის თანახმად, ნაკვეთები ბორჯომისა და ხარაგაულის ეროვნული პარკის ტერიტორიაზეა. ზუსტი საზღვრები და დაცულ ტერიტორიასთან კავშირი დასაზუსტებელია. არქიტექტურული გამოსახულება სავარაუდოდ ვიზუალიზაციაა.'],
 frames:[['forest',['Buildings among trees on a mountain slope','შენობები ტყიან ფერდობზე']]]},
 tbilisicentrali:{notes:records[2][4],report:records[2][2],
 frames:[['facade',['Georgian lettering above the station entrance','ქართული წარწერა სადგურის შესასვლელთან']],['escalator',['Overhead view of the escalators','ესკალატორების ხედი ზემოდან']],['retail',['Clothing displays in the promotional film','ტანსაცმლის განყოფილება სარეკლამო ფილმში']]]},
 '3':{page:3,notes:['The undated site record places the land about 8 km from central Tbilisi. It lists 209,500 m². The image appears to be a rendering.','საარქივო აღწერით, ნაკვეთი თბილისის ცენტრიდან დაახლოებით 8 კილომეტრშია. მითითებულია 209 500 მ² ფართობი. გამოსახულება სავარაუდოდ ვიზუალიზაციაა.']},
 '2':{page:2,notes:['GRDC located the site roughly 22 km northeast of Tbilisi and identified Mtskheta as the nearest major town. Its land assessment emphasised the size of the plot and access to routes running north and south as well as east and west. The highlighted area is indicative.','კომპანიის ცნობით, ნაკვეთი თბილისიდან დაახლოებით 22 კილომეტრში, ნატახტართან მდებარეობს. უახლოესი დიდი ქალაქი მცხეთაა. შეფასებისას კომპანიამ ხაზი გაუსვა ნაკვეთის ზომასა და ოთხივე მიმართულებით საგზაო კავშირებს. მონიშნული საზღვრები საორიენტაციოა.']},
 AirportLands:{page:1,notes:['The company described the area as an industrial location and highlighted the railway connection to the airport. It listed the logistics proposal among potential developments. The archive gives no date for the rail link or evidence that the hub was built. The highlighted boundaries are approximate.','კომპანიის აღწერაში ტერიტორია სამრეწველო ზონად არის მოხსენიებული. განსაკუთრებული ყურადღება ეთმობა აეროპორტთან სარკინიგზო კავშირს. ლოგისტიკური ცენტრი გეგმებში იყო შეტანილი. არქივში არ არის მითითებული რკინიგზის გახსნის თარიღი და არც ცენტრის აშენება დასტურდება. მონიშნული საზღვრები საორიენტაციოა.']}
}
