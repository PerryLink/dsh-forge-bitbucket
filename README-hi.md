<div align="center">

# dsh-forge-bitbucket

**DSH 0.4.x के लिए Bitbucket Cloud (bitbucket.org, REST API 2.0) फ़ोर्ज प्रदाता प्लगइन**

DSH 0.4.x · v0.1.7 · Forge Provider · शून्य रनटाइम निर्भरता

[简体中文](README.md) · [English](README-en.md) · [繁體中文](README-zh-TW.md) · [日本語](README-ja.md) · [한국어](README-ko.md) · **हिन्दी** · [Español](README-es.md) · [Português](README-pt.md) · [Français](README-fr.md) · [Deutsch](README-de.md) · [Русский](README-ru.md)

</div>

`dsh-forge-bitbucket` (Cordis ID: `perrylink-forge-bitbucket`) DSH 0.4.x के `ctx.forge` के लिए Bitbucket Cloud (`bitbucket.org`, REST API 2.0) प्रदाता है। यह 12-वर्ण संक्षिप्त कमिट हैश को पूर्ण 40-वर्ण SHA में विस्तारित करता है (LRU कैश), `mergeability/checks` जाँचता है और HTTP `202` असिंक्रोनस मर्ज पोलिंग करता है।

## मुख्य क्षमताएँ

- **संपूर्ण `ForgeProvider` सतह**: सभी आवश्यक PR पठन, diff, फ़ाइल, `markReady` और `merge` विधियाँ लागू करता है।
- **जाँच और विवरण विस्तार**: `fetchChecks`, `readDescription` और `snapshotBatchSize` समर्थित करता है।
- **Bitbucket Cloud अनुकूलन**: लघु हैश विस्तार, पिन किए गए `links.diff` / `links.diffstat` लिंक और `202 Accepted` मर्ज पोलिंग संभालता है।
- **आधुनिक प्रमाणीकरण**: `bearer` (`BITBUCKET_TOKEN`, डिफ़ॉल्ट) और `basic` (`BITBUCKET_EMAIL` + API टोकन) समर्थित; पुराने ऐप पासवर्ड अस्वीकृत हैं।

## एकीकरण सतह

| स्तर | समर्थित विधियाँ | विवरण |
| --- | --- | --- |
| निर्देशांक पार्सिंग | `repositoryFromRemote`, `changeRequestFromUrl`, `changeRequestUrl` | `bitbucket.org` रिमोट और PR लिंक मानकीकृत करता है। |
| PR पठन व फ़ाइलें | `fetch`, `findByHead`, `readiness`, `diff`, `fileText`, `fileUrl` | PR स्थिति, `mergeability/checks`, diff और फ़ाइलें पढ़ता है। |
| PR लेखन | `markReady`, `merge` | ड्राफ़्ट सक्रिय करता है और `202` पोलिंग सहित मर्ज करता है। |
| वैकल्पिक विस्तार | `fetchChecks`, `readDescription`, `snapshotBatchSize` | कमिट स्थिति, PR विवरण और बैच आकार देता है। |

## इंस्टॉलेशन

आवश्यकताएँ: DSH `>=0.3.0-rc.4 <0.4.0-0 || >=0.4.0-alpha.1 <0.5.0-0`, Node.js `^24.22.3 || >=26.13.1` (शुद्ध ESM, कोई रनटाइम निर्भरता नहीं)।

```bash
dsh plugin --profile <name> add dsh-forge-bitbucket
```

डिफ़ॉल्ट `bearer` प्रमाणीकरण के लिए `BITBUCKET_TOKEN` सेट करें, या `basic` मोड में `BITBUCKET_EMAIL` और स्कोप्ड API टोकन उपयोग करें।

## कॉन्फ़िगरेशन

| कुंजी | डिफ़ॉल्ट | विवरण |
| --- | --- | --- |
| `hosts` | `["bitbucket.org"]` | स्वीकृत Bitbucket Cloud होस्ट सूची। |
| `tokenEnv` | `"BITBUCKET_TOKEN"` | एक्सेस टोकन रखने वाले पर्यावरण चर का नाम। |
| `authMode` | `"bearer"` | प्रमाणीकरण मोड: `"bearer"` या `"basic"`। |
| `emailEnv` | `"BITBUCKET_EMAIL"` | `basic` मोड में Atlassian ईमेल का पर्यावरण चर। |
| `apiBaseUrl` | `undefined` | परीक्षण या गेटवे हेतु कस्टम REST API बेस URL। |
| `timeoutMs` | `15000` | प्रति अनुरोध HTTP टाइमआउट (मिलीसेकंड)। |

पोलिंग, कैश और पेजिनेशन विकल्प [docs/configuration.md](docs/configuration.md) में देखें।

## सुरक्षा और गोपनीयता

- **केवल आधुनिक क्रेडेंशियल**: पुराने Bitbucket ऐप पासवर्ड समर्थित नहीं हैं; टोकन URL/लॉग से बाहर रहते हैं।
- **पिन किए गए diff एंडपॉइंट**: केवल विश्वसनीय Bitbucket API होस्ट के `links.diff` और `links.diffstat` का अनुसरण करता है।
- **सत्यापन सीमा**: स्थानीय मॉक, वास्तविक `ForgeService` और अनाम रीड-ओनली जांच उत्तीर्ण हैं; लाइव लेखन अभी शेष है।

## दस्तावेज़ और लाइसेंस

- चीनी मार्केट विवरण: [docs/MARKET-zh.md](docs/MARKET-zh.md)
- अंग्रेज़ी मार्केट विवरण: [docs/MARKET-en.md](docs/MARKET-en.md)
- स्क्रीनशॉट स्टोरीबोर्ड: [docs/SCREENSHOT-STORYBOARD.md](docs/SCREENSHOT-STORYBOARD.md)
- विस्तृत कॉन्फ़िगरेशन और परिवार: [docs/configuration.md](docs/configuration.md) · [docs/family.md](docs/family.md)
- लाइसेंस: Apache-2.0, [LICENSE](LICENSE) देखें
