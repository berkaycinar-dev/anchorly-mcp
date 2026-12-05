**🌐 Language / Dil:** [English](README.md) | Türkçe

# Anchorly MCP sunucusu

[![CI](https://github.com/berkaycinar-dev/anchorly-mcp/actions/workflows/ci.yml/badge.svg)](https://github.com/berkaycinar-dev/anchorly-mcp/actions/workflows/ci.yml)
![Node.js](https://img.shields.io/badge/Node.js-22-5FA04E?logo=nodedotjs&logoColor=white)
![MCP](https://img.shields.io/badge/MCP-stdio-000000)
![Vitest](https://img.shields.io/badge/Tested%20with-Vitest-6E9F18?logo=vitest&logoColor=white)

Görev ve alışkanlık panosu [Anchorly](https://github.com/berkaycinar-dev/Anchorly) için bir [Model Context Protocol](https://modelcontextprotocol.io) sunucusu. Claude Code'un ya da başka bir MCP istemcisinin bir Anchorly hesabındaki görevleri ve adımlarını okumasını, eklemesini, düzenlemesini ve tamamlamasını; projeleri, günlük rutinleri ve takvimi okumasını sağlar. [Anchorly API](https://github.com/berkaycinar-dev/anchorly-api) ile kişisel erişim token'ı üzerinden konuşur ve yerelde stdio üzerinden çalışır; araçları [Claude web, masaüstü ve mobil](#uzak-claude-web-masaüstü-ve-mobil) için Anchorly API tarafından `/mcp` adresinde OAuth ile de sunulur.

---

## Araçlar

| Araç               | Ne yapar                                                                                                                                                                | API çağrısı                                                                                      | Kapsam                                                        |
| ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------- |
| `list_tasks`       | Tarih aralığı, durum (`open`, `completed`, `all`), proje ve başlıktaki metne (`query`) göre süzülmüş görevler; `collapseSeries` her tekrarlanan seriyi bir kez gösterir | `GET /tasks`                                                                                     | `tasks:read`                                                  |
| `get_today`        | Bugün sayfası: günün görevleri, önceki günlerden açık kalanlar, bugünkü işaretleriyle rutinler                                                                          | `GET /tasks`, `GET /routines`, `/routines/checks`                                                | `tasks:read`, `routines:read`                                 |
| `get_calendar`     | En fazla 62 gün için tarihli görevler, güne göre gruplu (Anchorly takvimi görev tarihlerinden oluşur)                                                                   | `GET /tasks`                                                                                     | `tasks:read`                                                  |
| `create_task`      | Başlık, tarih, saat, kategori, proje, pano sütunu, açıklama, önem, adımlar ve tekrarla görev ekler                                                                      | `POST /tasks`, `POST /tasks/bulk`                                                                | `tasks:write`                                                 |
| `update_task`      | Görevin pano sütunu (`boardStatus`) ve `repeat` dahil bazı alanlarını değiştirir; `null` tarihi, saati, projeyi ya da sütunu temizler                                   | `GET /tasks`, `PATCH /tasks/{id}`, `POST /tasks/bulk`, `POST /tasks/series/{repeatGroupId}/stop` | `tasks:read`, `tasks:write`                                   |
| `stop_series`      | Tekrarlanan seriyi bir günde (varsayılan bugün) bitirir: yalnızca o günden sonraki tamamlanmamış kopyaları kaldırır; geçmiş, bitiş günü ve tamamlanmış kopyalar kalır   | `GET /tasks`, `POST /tasks/series/{repeatGroupId}/stop`                                          | `tasks:read`, `tasks:write`                                   |
| `complete_task`    | Görevi tamamlandı olarak işaretler ya da yeniden açar                                                                                                                   | `GET /tasks`, `PATCH /tasks/{id}`                                                                | `tasks:read`, `tasks:write`                                   |
| `add_task_step`    | Göreve sona ya da bir sıraya kontrol listesi adımı ekler                                                                                                                | `GET /tasks`, `PATCH /tasks/{id}`                                                                | `tasks:read`, `tasks:write`                                   |
| `update_task_step` | Adımı işaretler, işaretini kaldırır ya da yeniden adlandırır; ID'si değişmez                                                                                            | `GET /tasks`, `PATCH /tasks/{id}`                                                                | `tasks:read`, `tasks:write`                                   |
| `remove_task_step` | Görevden tek bir adımı kaldırır                                                                                                                                         | `GET /tasks`, `PATCH /tasks/{id}`                                                                | `tasks:read`, `tasks:write`                                   |
| `list_projects`    | Projeler, ID'leri ve renkleri                                                                                                                                           | `GET /projects`                                                                                  | `projects:read`                                               |
| `create_project`   | Ad ve isteğe bağlı renkle proje ekler                                                                                                                                   | `POST /projects`                                                                                 | `projects:write`                                              |
| `update_project`   | Projeyi yeniden adlandırır ya da rengini değiştirir                                                                                                                     | `PATCH /projects/{id}`                                                                           | `projects:write`                                              |
| `list_routines`    | Günlük rutinler ve her birinin bir günde işaretli olup olmadığı                                                                                                         | `GET /routines`, `GET /routines/checks`                                                          | `routines:read`                                               |
| `check_routine`    | Günlük rutini bir gün için (varsayılan bugün) işaretler ya da işaretini kaldırır                                                                                        | `PUT /routines/{id}/checks/{date}`                                                               | `routines:write`                                              |
| `create_routine`   | Listenin sonuna günlük rutin ekler                                                                                                                                      | `POST /routines`                                                                                 | `routines:write`                                              |
| `update_routine`   | Günlük rutini yeniden adlandırır                                                                                                                                        | `PATCH /routines/{id}`                                                                           | `routines:write`                                              |
| `reorder_routines` | Günlük rutinlerin sırasını belirler; listede olmayanlar listelenenlerin ardından gelir                                                                                  | `POST /routines/reorder`, `GET /routines`                                                        | `routines:write` (yeni sırayı döndürmek için `routines:read`) |

Token'da `projects:read` varsa görev sonuçlarına proje adları eklenir; yoksa görev araçları yine çalışır. Her girdi, istek gönderilmeden önce Zod ile doğrulanır.

**Görev, proje ya da rutin silen bir araç yoktur.** Silme uygulamada kalır; böylece model yanlışlıkla veri silemez. İki araç yıkıcı olarak işaretlidir: `remove_task_step` tek bir kontrol listesi adımını kaldırır, `stop_series` tekrarlanan seriyi bitiş gününden sonraki tamamlanmamış kopyalarını kaldırarak bitirir (geçmiş ya da tamamlanmış kopyalara asla dokunmaz, bugünden önceki bir tarih kabul etmez). Rutinler buradan eklenebilir, yeniden adlandırılabilir, sıralanabilir ve işaretlenebilir ama silinemez.

`projects:write` ve `routines:write` eklenmeden önce oluşturulan token'larda bu kapsamlar yoktur; `create_project`, `update_project`, `check_routine` ve rutin yönetimi araçları bu durumda eksik kapsam mesajı döner. Token yeniden oluşturulur (Claude'a bağla ikisini de ister) ve `ANCHORLY_TOKEN` güncellenir.

---

## Gereksinimler

- Node.js 22 ya da üstü
- Bir Anchorly hesabı

---

## Hızlı kurulum: Claude'a bağla

1. Anchorly'de oturum açılır ve **Ayarlar > Erişim token'ları** açılır.
2. **Claude'a bağla** seçilir. Anchorly, bu araçların kullandığı kapsamlarla `Claude` adlı bir token oluşturur ve token'ın gömülü olduğu hazır komutu gösterir:

   ```bash
   claude mcp add anchorly -s user -e ANCHORLY_TOKEN=anc_your_token -- npx -y github:berkaycinar-dev/anchorly-mcp
   ```

3. Komut terminale yapıştırılır. **Claude Desktop** sekmesi aynı kurulumu `claude_desktop_config.json` için bir `mcpServers` bloğu olarak gösterir.

Komut yalnızca bir kez gösterilir ve token'ı içerir; gizli tutulmalıdır. `Claude` adlı bir token zaten varsa düğme yeniden oluşturmayı önerir ve eskisini iptal eder.

## Elle kurulum

### 1. Token oluşturma

1. **Ayarlar > Erişim token'ları** bölümünde bir ad (örneğin `Claude Code`) yazılır, gereken kapsamlar bırakılır ve bir süre seçilir.
2. **Token oluştur** seçilir ve token kopyalanır. Token `anc_` ile başlar ve yalnızca bir kez gösterilir; Anchorly yalnızca özetini saklar.

Token aynı sayfadan istendiği an iptal edilebilir. Token hesabı, parolayı, oturumları ya da ayarları değiştiremez ve başka token oluşturamaz.

### 2. Sunucuyu Claude Code'a ekleme

`npx` ile doğrudan GitHub'dan (paket npm'de yayımlanmadı; derleme adımı yoktur):

```bash
claude mcp add anchorly -s user \
  -e ANCHORLY_TOKEN=anc_your_token \
  -- npx -y github:berkaycinar-dev/anchorly-mcp
```

Ya da bir klondan:

```bash
git clone https://github.com/berkaycinar-dev/anchorly-mcp.git
cd anchorly-mcp
npm install --omit=dev
claude mcp add anchorly -s user \
  -e ANCHORLY_TOKEN=anc_your_token \
  -- node /path/to/anchorly-mcp/src/index.js
```

Windows'ta `npx`, `cmd` üzerinden başlatılır: `-- cmd /c npx -y github:berkaycinar-dev/anchorly-mcp`.

`-s user` sunucuyu her projede kullanılabilir yapar; yalnızca bu projeye eklemek için çıkarılır. Bağlantı `claude mcp list` ile ya da Claude Code içinde `/mcp` ile kontrol edilir. Ardından örneğin şöyle sorulabilir: "Anchorly'de bugün neler var?" ya da "Yarın 9:15'e dişçiyi arama görevi ekle".

### Claude Desktop

Şu blok `claude_desktop_config.json` dosyasına (Ayarlar > Geliştirici > Yapılandırmayı düzenle) eklenir ve uygulama yeniden başlatılır:

```json
{
  "mcpServers": {
    "anchorly": {
      "command": "npx",
      "args": ["-y", "github:berkaycinar-dev/anchorly-mcp"],
      "env": { "ANCHORLY_TOKEN": "anc_your_token" }
    }
  }
}
```

Token, istemcinin MCP yapılandırmasında saklanır. Bu dosya parola gibi korunmalı; token sızarsa Anchorly'den iptal edilmelidir.

---

## Yapılandırma

| Değişken              | Zorunlu | Açıklama                                                                                                                                |
| --------------------- | ------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| `ANCHORLY_TOKEN`      | Evet    | `anc_` ile başlayan kişisel erişim token'ı                                                                                              |
| `ANCHORLY_API_URL`    | Hayır   | Yalnızca kendi Anchorly API sunucusu kurulduysa, örneğin `https://your-anchorly-api.example.com`. Varsayılan: Anchorly'nin canlı API'si |
| `ANCHORLY_TIMEOUT_MS` | Hayır   | Tek bir API yanıtı için bekleme süresi, 1000 ile 300000 arası. Varsayılan `90000` (90 saniye)                                           |

Bkz. `.env.example`. Sunucu yalnızca ortam değişkenlerini okur; `.env` dosyası yüklemez.

## Uzak: Claude web, masaüstü ve mobil

Claude uygulamaları MCP sunucularına stdio ile değil internet üzerinden bağlanır. Onlar için [Anchorly API](https://github.com/berkaycinar-dev/anchorly-api) aynı araçları `/mcp` adresinde Streamable HTTP ile sunar ve Claude'u OAuth ile giriş yaptırır; hiçbir yere token yapıştırılmaz.

1. Claude'da **Ayarlar > Bağlayıcılar**'ı aç, **Özel bağlayıcı ekle**'yi seç ve `https://anchorly-api-sssx.onrender.com/mcp` adresini gir (Anchorly bunu **Ayarlar > Erişim token'ları**'nda gösterir).
2. Claude, Anchorly'nin onay sayfasını açar. Gerekirse giriş yap, istenen izinlere bak ve **İzin ver**'i seç.
3. Bağlayıcı aynı hesaba giriş yapmış tüm Claude uygulamalarında, mobilde de çalışır. Bağlantıyı Anchorly'de **Ayarlar > Erişim token'ları > Bağlı uygulamalar**'dan kesebilir ya da Claude'dan kaldırabilirsin.

Araçların tek kaynağı bu pakettir. stdio sunucusunun yanında API'nin bağladığı parçaları da dışa aktarır:

```js
import {
  createApiClient,
  createServer,
  createStatelessMcpHandler,
} from "anchorly-mcp";

const handle = createStatelessMcpHandler({
  // Her istekte, sunucu çağıranın token'ını denetledikten sonra çağrılır.
  getApi: (request) =>
    createApiClient({ apiUrl, token: request.mcpAuth.token, remote: true }),
});
// POST /mcp -> handle(request, response, parsedBody); GET ve DELETE 405 döner.
```

İşleyici durumsuzdur (oturum ya da SSE akışı yok) ve kimlik doğrulamaz; kimliği doğrulanmamış isteklere önce sunucu `401` dönmelidir. `remote: true` yalnızca hata mesajlarını "Claude'da yeniden bağla" olarak değiştirir.

---

## Davranış

- **Yavaş ilk istek:** ücretsiz barındırma planındaki bir API uykuya geçebilir ve ilk isteğe yanıt vermesi bir dakikayı bulabilir. Sunucu 90 saniyeye kadar bekler; zaman aşımı, ağ hatası ya da `502`, `503`, `504` yanıtından sonra bir kez daha dener. İsteği tekrarlamak güvenlidir: yeni görevler burada üretilen bir ID taşır, bu yüzden tekrarlanan oluşturma aynı görevi döndürür; güncellemeler de mutlak değer yazar.
- **Bugün:** araca `date` verilmezse sunucunun çalıştığı makinenin yerel tarihi.
- **Uygulamayla aynı kurallar:** yeni görevler oluşturulma zamanına göre sıralanır, `get_today` Bugün sayfasının gösterdiğini gösterir, görev tamamlanınca tamamlanma tarihi olarak görevin tarihi (tarihsiz görevlerde bugün) yazılır. Yazma istekleri `X-Client-Time` gönderir; böylece API'nin son yazan kazanır kuralı bunları uygulamadaki düzenlemelerle karşılaştırır.
- **Anlaşılır hatalar:** geçersiz ya da iptal edilmiş token, eksik kapsam, bulunamayan görev, istek sınırı ya da ulaşılamayan API için ne yapılacağını söyleyen kısa bir mesaj döner. Token hiçbir mesajda görünmez; stdout yalnızca MCP protokolünü taşır, durum satırları stderr'e yazılır.
- **Proje panosu:** `boardStatus` `todo` ya da `doing` olur. Panonun tamamlandı sütunu tamamlanmış görevleri gösterir; onun için `complete_task` kullanılır. Uygulamada kartı taşımak gibi, `todo` ya da `doing` vermek tamamlanmış görevi yeniden açar; `null` sütunu görevin adımlarına göre uygulamaya bırakır.
- **Tekrarlanan görevler:** uygulama tekrarlanan görevi her gün için ayrı bir görev olarak saklar. `repeat` `daily` ya da `weekly` olunca (tarih gerekir) `create_task` ve `update_task` 120 gün ilerisine kadarki kopyaları, uygulamanın vereceği ID'lerle tek istekte oluşturur; uygulama da kopyaları tamamlamayı sürdürür. Serinin son görevinde `repeat: "none"` seriyi durdurur. Serisinde sonraki kopyaları olan bir görev `update_task` ile değiştirilmez, çünkü bu o kopyaları kaldırmak demektir. `stop_series` seriyi bir günde (varsayılan bugün, daha önce olamaz) bitirir: o günden sonraki tamamlanmamış kopyalar kaldırılır, kalan her kopya `repeat: "none"` olur, böylece uygulama kopyaları yeniden oluşturmaz; kopyalar uygulamanın arşivinde birlikte kalır. Serinin son görevinde `repeat` değiştirilince eski seri önce aynı şekilde durdurulur.
- **Arama:** `query` başlıkta büyük-küçük harf ayırmadan arar; `I`, `ı`, `İ` ve `i` birbirini tutar, böylece Türkçe ve İngilizce yazım ikisi de çalışır. `collapseSeries` ile her tekrarlanan seri bir kez görünür: bugünden itibaren sıradaki görevi (seri geçmişte kaldıysa en sonuncusu) ve `seriesCount` ile.
- **Adımlar:** adım araçları görevi okur ve kontrol listesinin tamamını geri gönderir; diğer adımların ID'leri değişmez.

---

## Geliştirme

```bash
npm install
npm test          # Vitest; her araç sahte bir fetch ile kontrol edilir
npm run lint
npm run format:check
```

Testler gerçek bir MCP istemcisini sunucuya bellekte bağlar ve her aracın gönderdiği HTTP isteklerini kontrol eder.

```text
src/
├── index.js      giriş noktası: ortamı okur, stdio taşımasını başlatır
├── library.js    Anchorly API'nin kullandığı paket dışa aktarımları (uzak /mcp)
├── http.js       durumsuz Streamable HTTP işleyicisi
├── server.js     MCP sunucusunu oluşturur
├── tools.js      araç tanımları ve girdi şemaları
├── apiClient.js  HTTP istemcisi: token, zaman aşımı, tek yeniden deneme, okunur hatalar
├── tasks.js      süzme, sıralama ve Bugün kuralı
└── config.js     ortam değişkenleri
test/             testler ve yardımcılar
```

---

## Lisans

[MIT](LICENSE)
