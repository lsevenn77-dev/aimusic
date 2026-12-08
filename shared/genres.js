import {normalizeSearch,SEARCH_ALIASES} from './search.js';

export const GENRES=['K-POP','Pop','Dark Pop','Ballad','R&B','Soul','Hip-Hop','Rock','Alternative','Indie Pop','EDM','Electronic','Synth Pop','City Pop','Lo-fi','Jazz','Blues','Folk','Acoustic','Country','Classical','Ambient','Fusion','Korean Folklore Fusion','World Music','국악','트로트','J-POP','OST','Instrumental','Dance','Funk','Disco','Metal','Punk','Reggae','Latin','Reggaeton','Afrobeats','House','Techno','Trance','Drum & Bass','Trap','Gospel','New Age','Chillout','Cinematic','Orchestral','Children'];
export const validGenre=value=>typeof value==='string'&&value.trim().length>0&&value===value.trim()&&value.length<=80&&!/[\x00-\x1f\x7f]/.test(value);
export const validClassificationLabel=value=>validGenre(value)&&!/[<>\p{Cc}\p{Cf}]/u.test(value.normalize('NFKC'))&&/[\p{L}\p{N}]/u.test(value);
export const taxonomyIdentity=value=>value.normalize('NFKC').trim().toLowerCase();
export const RECOMMENDED_GENRES=GENRES.slice(0,12);
export const GENRE_LABELS = {
 'K-POP':'케이팝', Pop:'팝', 'Dark Pop':'다크 팝', Ballad:'발라드', 'R&B':'알앤비', Soul:'소울', 'Hip-Hop':'힙합',
 Rock:'록', Alternative:'얼터너티브', 'Indie Pop':'인디 팝', EDM:'이디엠', Electronic:'일렉트로닉', 'Synth Pop':'신스팝',
 'City Pop':'시티팝', 'Lo-fi':'로파이', Jazz:'재즈', Blues:'블루스', Folk:'포크', Acoustic:'어쿠스틱', Country:'컨트리',
 Classical:'클래식', Ambient:'앰비언트', Fusion:'퓨전', 'Korean Folklore Fusion':'국악 퓨전', 'World Music':'월드 뮤직',
 'J-POP':'제이팝', OST:'오리지널 사운드트랙', Instrumental:'연주곡', Dance:'댄스', Funk:'펑크 (Funk)', Disco:'디스코',
 Metal:'메탈', Punk:'펑크 록', Reggae:'레게', Latin:'라틴', Reggaeton:'레게톤', Afrobeats:'아프로비츠', House:'하우스',
 Techno:'테크노', Trance:'트랜스', 'Drum & Bass':'드럼 앤 베이스', Trap:'트랩', Gospel:'가스펠', 'New Age':'뉴에이지',
 Chillout:'칠아웃', Cinematic:'시네마틱', Orchestral:'오케스트라', Children:'어린이 음악'
};
export const catalogGenres=selected=>validGenre(selected)&&!GENRES.includes(selected)?[...GENRES,selected]:GENRES;
const extraAliases=new Map(SEARCH_ALIASES.map(group=>[group[0],group.slice(1)]));
extraAliases.set('국악',['Korean Traditional Music','Gugak']);
extraAliases.set('트로트',['Trot']);
export const uploadGenreAliases=Object.fromEntries(GENRES.map(genre=>[
 genre,[...new Set([genre,GENRE_LABELS[genre]||genre,...(extraAliases.get(genre)||[])])]
]));
const genreSearchKey=value=>normalizeSearch(value.normalize('NFKC'));
export function searchGenres(value){
 const key=genreSearchKey(value);
 return key?GENRES.filter(genre=>uploadGenreAliases[genre].some(alias=>genreSearchKey(alias).includes(key))):GENRES;
}
export function canonicalGenre(value){
 const name=value.trim(),key=genreSearchKey(name);
 return GENRES.find(genre=>uploadGenreAliases[genre].some(alias=>genreSearchKey(alias)===key))||name;
}
export const genreIdentity=value=>taxonomyIdentity(canonicalGenre(value));
export const MOODS=[
 {id:'comfort',name:'위로 · 감성',caption:'마음을 다독이는 음악',symbol:'heart'},
 {id:'energy',name:'기분 업',caption:'오늘의 에너지를 채웁니다',symbol:'sparkles'},
 {id:'focus',name:'집중',caption:'작업과 공부에 몰입할 때',symbol:'volume'},
 {id:'drive',name:'드라이브',caption:'길 위에서 만나는 사운드',symbol:'compass'},
 {id:'sleep',name:'잠들기 전',caption:'하루를 천천히 마무리합니다',symbol:'clock'},
 {id:'workout',name:'운동',caption:'리듬에 맞춰 한 걸음 더',symbol:'chart'},
 {id:'romance',name:'설렘 · 사랑',caption:'마음이 가까워지는 순간',symbol:'heart'},
 {id:'nostalgia',name:'추억',caption:'다시 떠오르는 그때의 마음',symbol:'clock'},
 {id:'rain',name:'비 오는 날',caption:'차분하게 스며드는 음악',symbol:'heart'},
 {id:'night',name:'밤 · 새벽',caption:'깊어진 밤에 어울리는 음악',symbol:'clock'},
 {id:'party',name:'파티',caption:'함께 즐기는 신나는 리듬',symbol:'users'},
 {id:'meditation',name:'휴식 · 명상',caption:'잠시 숨을 고르는 시간',symbol:'compass'}
];
export function canonicalMood(value){
 const label=value.trim(),key=taxonomyIdentity(label);
 return MOODS.find(m=>m.id===key||taxonomyIdentity(m.name)===key)?.id||label;
}
export const moodName=value=>MOODS.find(m=>m.id===value)?.name||value;
export const CLASSIFICATION_VERSION='music-v1';
export function parseList(value){if(Array.isArray(value))return value;try{const a=JSON.parse(value||'[]');return Array.isArray(a)?a:[];}catch{return [];}}
export function trackClassification(track){const gs=parseList(track.genres_json),ms=parseList(track.moods_json);return {...track,genres:gs.length?gs:track.genre?[track.genre]:[],moods:ms};}
export const genreFilterSQL=(alias='t')=>`(${alias}.genre=? COLLATE NOCASE OR EXISTS(SELECT 1 FROM json_each(${alias}.genres_json) jg WHERE jg.value=? COLLATE NOCASE))`;
export const moodFilterSQL=(alias='t')=>`EXISTS(SELECT 1 FROM json_each(${alias}.moods_json) jm WHERE jm.value=? COLLATE NOCASE)`;
export function normalizeClassification(value){
 const genres=[...new Set(parseList(value?.genres))],moods=[...new Set(parseList(value?.moods))];
 if(!genres.length||genres.length>3||genres.some(g=>!GENRES.includes(g))||moods.length>4||moods.some(m=>!MOODS.some(x=>x.id===m)))throw new Error('Invalid music classification');
 return {genres,moods,reason:String(value.reason||'').slice(0,600),suggested_genre:String(value.suggested_genre||'').slice(0,80)};
}
