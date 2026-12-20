
const $ = (id) => document.getElementById(id);

let peer = null;
let localStream = null;
let roomCode = null;
let isHost = false;
let connected = false;
let muted = false;

const calls = new Map();
const connections = new Map();
const participants = new Set();

function hostId(code) {
  return "sesliodam-" + code;
}

function showChat() {
  $("entry").classList.add("hidden");
  $("chat").classList.remove("hidden");
  $("roomCode").textContent = roomCode;
}

function updateStatus(message) {
  $("status").textContent = message;
}


function updateParticipants() {
  $("participants").innerHTML = "";

  const others = [...participants].filter(
    id => id !== peer?.id
  );

  ["Sen", ...others.map(
    (_, i) => "Arkadaş " + (i + 1)
  )].forEach(name => {
    const item = document.createElement("div");
    item.className = "person";
    item.textContent = "👤 " + name;
    $("participants").appendChild(item);
  });
}


function addAudio(call) {
  call.on("stream", (remoteStream) => {
    let audio = document.getElementById(
      "audio-" + call.peer
    );

    if (!audio) {
      audio = document.createElement("audio");
      audio.id = "audio-" + call.peer;
      audio.autoplay = true;
      audio.playsInline = true;
      document.body.appendChild(audio);
    }

    audio.srcObject = remoteStream;

    audio.play().catch(() => {
      updateStatus("Ses için ekrana dokun.");
    });
  });

  call.on("close", () => {
    removeCall(call.peer);
  });

  call.on("error", () => {
    removeCall(call.peer);
  });
}

function removeCall(id) {
  const call = calls.get(id);

  if (call) {
    call.close();
    calls.delete(id);
  }

  const audio = document.getElementById("audio-" + id);

  if (audio) audio.remove();

  participants.delete(id);
  updateParticipants();
}

function receiveCall() {
  peer.on("call", (call) => {
    call.answer(localStream);

    calls.set(call.peer, call);
    participants.add(call.peer);

    addAudio(call);
    updateParticipants();
  });
}

function callPeer(id) {
  if (!peer || !localStream || id === peer.id) return;
  if (calls.has(id)) return;

  const call = peer.call(id, localStream);

  if (!call) return;

  calls.set(id, call);
  participants.add(id);

  addAudio(call);
  updateParticipants();
}

function setupHostConnections() {
  peer.on("connection", (conn) => {
    connections.set(conn.peer, conn);

    conn.on("data", (message) => {
      if (message.type === "join") {
        participants.add(conn.peer);

        conn.send({
          type: "roster",
          peers: [peer.id, ...participants]
        });

        connections.forEach((other, id) => {
          if (id !== conn.peer && other.open) {
            other.send({
              type: "new",
              id: conn.peer
            });
          }
        });

        callPeer(conn.peer);
        updateParticipants();
        updateStatus("Arkadaşın katıldı!");
      }
    });

    conn.on("close", () => {
      connections.delete(conn.peer);
      participants.delete(conn.peer);
      removeCall(conn.peer);

      connections.forEach((other) => {
        if (other.open) {
          other.send({
            type: "left",
            id: conn.peer
          });
        }
      });
    });
  });
}

function setupGuestConnections() {
  peer.on("call", (call) => {
    call.answer(localStream);
    calls.set(call.peer, call);
    addAudio(call);
  });
}

function setupGuest(host) {
  const conn = peer.connect(host);

  conn.on("open", () => {
    conn.send({ type: "join" });
    updateStatus("Odaya bağlandın!");
  });

  conn.on("data", (message) => {
    if (message.type === "roster") {
      participants.clear();

      message.peers.forEach((id) => {
        if (id !== peer.id) participants.add(id);
      });

      updateParticipants();
      updateStatus("Sohbete bağlandın!");
    }

    if (message.type === "new") {
      if (message.id !== peer.id) {
        participants.add(message.id);
        callPeer(message.id);
        updateParticipants();
      }
    }

    if (message.type === "left") {
      removeCall(message.id);
    }
  });

  conn.on("error", () => {
    updateStatus("Oda bağlantısı başarısız.");
  });
}

async function startRoom(code, host) {
  if (connected) return;

  roomCode = code;
  isHost = host;

  try {
    updateStatus("Mikrofon izni bekleniyor...");

    localStream = await navigator.mediaDevices
      .getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true
        },
        video: false
      });

    peer = isHost
      ? new Peer(hostId(roomCode))
      : new Peer();

    showChat();

    peer.on("open", (id) => {
      connected = true;

      if (isHost) {
        
        setupHostConnections();
        receiveCall();
        updateParticipants();
        updateStatus("Odan hazır! Arkadaşlarını bekle.");
      } else {
        setupGuestConnections();
        setupGuest(hostId(roomCode));
        updateStatus("Odaya bağlanılıyor...");
      }
    });

    peer.on("error", (error) => {
      console.error(error);

      updateStatus(
        error.type === "unavailable-id"
          ? "Bu oda kodu kullanımda. Yeni oda oluştur."
          : "Bağlantı hatası: " + error.type
      );
    });

    peer.on("disconnected", () => {
      updateStatus("Sunucuyla bağlantı kesildi.");
    });

  } catch (error) {
    console.error(error);

    alert(
      "Mikrofon açılamadı. Tarayıcı mikrofon iznini kontrol et."
    );

    cleanup();
  }
}

$("createBtn").onclick = () => {
  const code = crypto.randomUUID()
    .replaceAll("-", "")
    .slice(0, 12);

  history.replaceState(
    {},
    "",
    "?oda=" + code
  );

  startRoom(code, true);
};

$("joinBtn").onclick = () => {
  const code = $("roomInput").value.trim();

  if (!/^[a-f0-9]{12}$/i.test(code)) {
    alert("Geçerli bir oda kodu gir.");
    return;
  }

  history.replaceState(
    {},
    "",
    "?oda=" + code
  );

  startRoom(code, false);
};

$("copyBtn").onclick = async () => {
  try {
    await navigator.clipboard.writeText(
      location.href
    );

    updateStatus("Oda bağlantısı kopyalandı!");
  } catch {
    updateStatus("Bağlantı kopyalanamadı.");
  }
};

$("micBtn").onclick = () => {
  if (!localStream) return;

  muted = !muted;

  localStream.getAudioTracks().forEach((track) => {
    track.enabled = !muted;
  });

  $("micBtn").textContent = muted
    ? "🔇 Mikrofonu Aç"
    : "🎙️ Mikrofonu Kapat";

  $("micBtn").classList.toggle("muted", muted);
};

function cleanup() {
  calls.forEach((call) => call.close());
  connections.forEach((conn) => conn.close());

  calls.clear();
  connections.clear();
  participants.clear();

  if (localStream) {
    localStream.getTracks().forEach((track) => {
      track.stop();
    });
  }

  document.querySelectorAll("audio").forEach((audio) => {
    audio.remove();
  });

  if (peer && !peer.destroyed) {
    peer.destroy();
  }

  peer = null;
  localStream = null;
  connected = false;
}

$("leaveBtn").onclick = () => {
  cleanup();

  location.href = location.pathname;
};

// Paylaşılan oda bağlantısı ile otomatik katılım
const params = new URLSearchParams(location.search);
const existingRoom = params.get("oda");

if (existingRoom) {
  $("roomInput").value = existingRoom;
}
