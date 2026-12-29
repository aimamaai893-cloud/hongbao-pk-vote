// 公開版資料接口：畫面與空間版完全相同（同一份程式碼），
// 資料改走 Supabase。攔截空間版的 ./actions 請求，
// 在瀏覽器裡直接對 Supabase REST 做讀寫，回傳相同格式。
(function () {
  var SUPABASE_URL = "https://zqowagfqiehhyrxmvfkq.supabase.co";
  var SUPABASE_KEY = "sb_publishable_GBqsDUGs7F1gZs2-E-hWzg_XArBNnEe";
  var DEADLINE = new Date("2027-01-11T02:00:00.000Z"); // 2027/1/11 上午10:00 台灣時間
  var originalFetch = window.fetch.bind(window);

  var idToUuid = {}; // 數字 id（畫面用） -> Supabase uuid

  function closed() {
    return Date.now() >= DEADLINE.getTime();
  }

  function deviceId(voterToken) {
    var stored = null;
    try {
      stored = localStorage.getItem("hb_device");
      if (!stored && voterToken) {
        stored = voterToken;
        localStorage.setItem("hb_device", stored);
      }
    } catch (e) {}
    return stored || voterToken;
  }

  function readJson(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function writeJson(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch (e) {}
  }

  function myWorks() {
    return readJson("hb_my_works", []);
  }

  function myScores() {
    return readJson("hb_my_scores", {});
  }

  function sbFetch(path, options) {
    options = options || {};
    var headers = {
      apikey: SUPABASE_KEY,
      Authorization: "Bearer " + SUPABASE_KEY,
      "Content-Type": "application/json",
    };
    if (options.prefer) headers.Prefer = options.prefer;
    return originalFetch(SUPABASE_URL + "/rest/v1/" + path, {
      method: options.method || "GET",
      headers: headers,
      body: options.body ? JSON.stringify(options.body) : undefined,
    }).then(function (res) {
      return res.text().then(function (text) {
        var data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch (e) {}
        if (!res.ok) {
          var msg =
            (data && (data.message || data.hint || data.details)) ||
            "資料連線失敗，請再試一次。";
          throw new Error(msg);
        }
        return data;
      });
    });
  }

  function fetchArtworks() {
    return sbFetch(
      "artworks?select=id,nickname,team,title,image_data,created_at&order=created_at.asc",
    ).then(function (rows) {
      rows = rows || [];
      idToUuid = {};
      rows.forEach(function (row, i) {
        idToUuid[i + 1] = row.id;
      });
      return rows;
    });
  }

  function getState(args) {
    var open = !closed();
    var revealed = !open;
    return fetchArtworks().then(function (rows) {
      var scoresPromise = revealed
        ? sbFetch("scores?select=artwork_id,scorer_device,creativity,aesthetics,blessing")
        : Promise.resolve([]);
      return scoresPromise.then(function (scoreRows) {
        scoreRows = scoreRows || [];
        var mine = myWorks();
        var scores = myScores();
        var artworks = rows.map(function (row, i) {
          var ss = scoreRows.filter(function (s) {
            return s.artwork_id === row.id;
          });
          function avg(key) {
            if (!revealed || !ss.length) return null;
            return (
              ss.reduce(function (sum, s) {
                return sum + s[key];
              }, 0) / ss.length
            );
          }
          var avgCreativity = avg("creativity");
          var avgBeauty = avg("aesthetics");
          var avgBlessing = avg("blessing");
          var total =
            avgCreativity !== null && avgBeauty !== null && avgBlessing !== null
              ? avgCreativity * 4 + avgBeauty * 3.5 + avgBlessing * 2.5
              : null;
          var local = scores[row.id] || null;
          var remoteMine = revealed
            ? ss.filter(function (s) {
                return s.scorer_device === deviceId(args.voterToken);
              })[0]
            : null;
          var myScore = local
            ? {
                creativity: local.creativity,
                beauty: local.aesthetics,
                blessing: local.blessing,
              }
            : remoteMine
              ? {
                  creativity: remoteMine.creativity,
                  beauty: remoteMine.aesthetics,
                  blessing: remoteMine.blessing,
                }
              : null;
          return {
            id: i + 1,
            authorName: row.nickname,
            team: row.team,
            title: row.title || "畫紅包作品",
            note: "",
            imageUrl: row.image_data,
            createdAt: row.created_at,
            isMine: mine.indexOf(row.id) !== -1,
            canDelete: false,
            scoreCount: revealed ? ss.length : 0,
            avgCreativity: avgCreativity,
            avgBeauty: avgBeauty,
            avgBlessing: avgBlessing,
            total: total,
            myScore: myScore,
          };
        });
        var voters = {};
        scoreRows.forEach(function (s) {
          voters[s.scorer_device] = true;
        });
        return {
          votingOpen: open,
          scoresRevealed: revealed,
          votingDeadline: DEADLINE.toISOString(),
          isOwner: false,
          voterCount: revealed ? Object.keys(voters).length : 0,
          artworks: artworks,
        };
      });
    });
  }

  // 照片太大時縮小，符合資料庫 image_data 長度上限
  function shrinkImage(imageBase64, mimeType) {
    var dataUrl = "data:" + mimeType + ";base64," + imageBase64;
    if (dataUrl.length < 1100000) return Promise.resolve(dataUrl);
    return new Promise(function (resolve) {
      var img = new Image();
      img.onload = function () {
        var max = 1000;
        var scale = Math.min(1, max / Math.max(img.width, img.height));
        var canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        var q = 0.82;
        var out = canvas.toDataURL("image/jpeg", q);
        while (out.length > 900000 && q > 0.4) {
          q -= 0.12;
          out = canvas.toDataURL("image/jpeg", q);
        }
        resolve(out);
      };
      img.onerror = function () {
        resolve(dataUrl);
      };
      img.src = dataUrl;
    });
  }

  function addArtwork(args) {
    if (closed()) {
      return Promise.reject(
        new Error("投票已截止，作品上傳也關閉了。"),
      );
    }
    return shrinkImage(args.imageBase64, args.mimeType).then(function (imageData) {
      return sbFetch("artworks", {
        method: "POST",
        prefer: "return=minimal",
        body: {
          nickname: args.authorName,
          team: args.team,
          title: args.title || null,
          image_data: imageData,
          device_id: deviceId(args.voterToken),
        },
      }).then(function () {
        return fetchArtworks().then(function (rows) {
          var matches = rows.filter(function (r) {
            return (
              r.nickname === args.authorName &&
              r.team === args.team &&
              (r.title || "") === (args.title || "")
            );
          });
          var created = matches[matches.length - 1];
          if (created) {
            var works = myWorks();
            if (works.indexOf(created.id) === -1) works.push(created.id);
            writeJson("hb_my_works", works);
            return { id: rows.indexOf(created) + 1 };
          }
          return { id: rows.length };
        });
      });
    });
  }

  function submitScore(args) {
    if (closed()) {
      return Promise.reject(new Error("投票已截止，不能再評分了。"));
    }
    var uuid = idToUuid[args.artworkId];
    var ensure = uuid
      ? Promise.resolve()
      : fetchArtworks().then(function () {
          uuid = idToUuid[args.artworkId];
        });
    return ensure.then(function () {
      if (!uuid) throw new Error("找不到這件作品，可能已被刪除。");
      if (myWorks().indexOf(uuid) !== -1) {
        throw new Error("這是你的作品，不能評自己的喔，去幫夥伴打分吧！");
      }
      return sbFetch("scores?on_conflict=artwork_id,scorer_device", {
        method: "POST",
        prefer: "resolution=merge-duplicates,return=minimal",
        body: {
          artwork_id: uuid,
          scorer_nickname: args.voterName || "匿名",
          scorer_device: deviceId(args.voterToken),
          creativity: args.creativity,
          aesthetics: args.beauty,
          blessing: args.blessing,
          updated_at: new Date().toISOString(),
        },
      }).then(function () {
        var scores = myScores();
        scores[uuid] = {
          creativity: args.creativity,
          aesthetics: args.beauty,
          blessing: args.blessing,
        };
        writeJson("hb_my_scores", scores);
        return { ok: true };
      });
    });
  }

  var actions = {
    getState: getState,
    addArtwork: addArtwork,
    submitScore: submitScore,
    deleteArtwork: function () {
      return Promise.reject(
        new Error("公開版目前不能刪除作品，需要刪除請聯絡主辦。"),
      );
    },
    setVotingOpen: function () {
      return Promise.reject(
        new Error("公開版截止時間固定 2027/1/11 上午10:00，時間到自動公布。"),
      );
    },
  };

  function jsonResponse(body, status) {
    return new Response(JSON.stringify(body), {
      status: status || 200,
      headers: { "content-type": "application/json" },
    });
  }

  window.fetch = function (input, init) {
    var url = typeof input === "string" ? input : input && input.url;
    var pathname = "";
    try {
      pathname = new URL(url, window.location.href).pathname;
    } catch (e) {}
    if (pathname.endsWith("/_viewer") || pathname.indexOf("/_viewer/") !== -1) {
      return Promise.resolve(jsonResponse({ ok: false }));
    }
    if (pathname.endsWith("/actions")) {
      var payload = {};
      try {
        payload = JSON.parse((init && init.body) || "{}");
      } catch (e) {}
      var handler = actions[payload.action];
      if (!handler) {
        return Promise.resolve(
          jsonResponse({ error: "這個操作在公開版不支援。" }, 400),
        );
      }
      return handler(payload.args || {}).then(
        function (data) {
          return jsonResponse({ data: data });
        },
        function (err) {
          return jsonResponse(
            { error: err instanceof Error ? err.message : "操作失敗，請再試一次。" },
            400,
          );
        },
      );
    }
    return originalFetch(input, init);
  };
})();
