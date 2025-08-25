let peer;
let connections = []; // For host: connections to clients
let clientIDs = []; // For host: list of client peer IDs
let myID;
let myStream;
let isHost = false;
let roomID;
let video = document.getElementById('video-player');
let called = new Set(); // To track called peers for voice

function generateRoomID() {
  return 'room-' + Math.random().toString(36).substr(2, 9);
}

// Get room from URL
const urlParams = new URLSearchParams(window.location.search);
roomID = urlParams.get('room');

if (!roomID) {
  isHost = true;
  roomID = generateRoomID();
  window.history.pushState({}, '', `?room=${roomID}`);
}

peer = new Peer(isHost ? roomID : undefined);

peer.on('open', (id) => {
  myID = id;
  console.log('My peer ID:', myID);

  // Get audio stream (prompts for permission)
  navigator.mediaDevices.getUserMedia({ audio: true })
    .then((stream) => {
      myStream = stream;
    })
    .catch((err) => {
      console.error('Failed to get audio stream:', err);
    });

  if (!isHost) {
    // Client: Connect to host for data sync
    let conn = peer.connect(roomID);
    conn.on('open', () => {
      console.log('Connected to host');
    });
    conn.on('data', receiveData);
    conn.on('close', () => {
      console.log('Connection to host closed');
    });
  }
});

// Handle incoming calls (voice)
peer.on('call', (call) => {
  if (myStream) {
    call.answer(myStream);
    call.on('stream', (remoteStream) => {
      playRemoteAudio(remoteStream);
    });
  } else {
    navigator.mediaDevices.getUserMedia({ audio: true })
      .then((stream) => {
        myStream = stream;
        call.answer(myStream);
        call.on('stream', (remoteStream) => {
          playRemoteAudio(remoteStream);
        });
      })
      .catch((err) => {
        console.error('Failed to answer call:', err);
      });
  }
});

if (isHost) {
  // Host: Handle incoming data connections from clients
  peer.on('connection', (conn) => {
    const clientID = conn.peer;
    connections.push(conn);
    clientIDs.push(clientID);

    conn.on('open', () => {
      console.log('New client connected:', clientID);
      // Send current video src and state
      if (video.src) {
        conn.send({ type: 'video_src', url: video.src });
        sendState();
      }
      // Broadcast updated peer list for voice mesh
      broadcastPeerList();
    });

    conn.on('data', (data) => {
      if (data.type === 'seek') {
        video.currentTime = data.time;
        sendState(); // Broadcast new state
      }
    });

    conn.on('close', () => {
      connections = connections.filter((c) => c !== conn);
      clientIDs = clientIDs.filter((id) => id !== clientID);
      console.log('Client disconnected:', clientID);
      broadcastPeerList();
    });
  });
}

// Function to broadcast data to all clients (host only)
function broadcast(data) {
  connections.forEach((conn) => conn.send(data));
}

// Broadcast peer list (host only)
function broadcastPeerList() {
  const allPeers = [myID, ...clientIDs];
  broadcast({ type: 'peer_list', list: allPeers });
}

// Receive data (clients only)
function receiveData(data) {
  if (data.type === 'state') {
    video.currentTime = data.time;
    if (data.playing) {
      video.play().catch((err) => console.error('Play error:', err));
    } else {
      video.pause();
    }
  } else if (data.type === 'video_src') {
    video.src = data.url;
    video.load();
    video.play().catch((err) => console.error('Video load/play error:', err));
  } else if (data.type === 'peer_list') {
    data.list.forEach((otherID) => {
      if (otherID !== myID && myID < otherID && !called.has(otherID)) {
        if (myStream) {
          let call = peer.call(otherID, myStream);
          call.on('stream', (remoteStream) => {
            playRemoteAudio(remoteStream);
          });
          called.add(otherID);
        }
      }
    });
  }
}

// Send current state (host only)
function sendState() {
  const state = {
    type: 'state',
    playing: !video.paused,
    time: video.currentTime,
  };
  broadcast(state);
}

// Play remote audio stream
function playRemoteAudio(stream) {
  const audio = new Audio();
  audio.srcObject = stream;
  audio.play().catch((err) => console.error('Audio play error:', err));
}

// Video event listeners for sync (host only)
video.addEventListener('play', () => {
  if (isHost) sendState();
});
video.addEventListener('pause', () => {
  if (isHost) sendState();
});
video.addEventListener('seeked', () => {
  if (isHost) sendState();
});

// For clients, to request seek
video.addEventListener('seeked', () => {
  if (!isHost) {
    let conn = peer.connect(roomID); // Ensure connection exists
    conn.on('open', () => {
      conn.send({ type: 'seek', time: video.currentTime });
    });
  }
});

// Store hostConn for clients
let hostConn;
if (!isHost) {
  hostConn = peer.connect(roomID);
  hostConn.on('open', () => {
    console.log('Connected to host');
  });
  hostConn.on('data', receiveData);
  hostConn.on('close', () => {
    console.log('Connection to host closed');
  });
}

// Event listeners for buttons
document.getElementById('fullScreenBtn').addEventListener('click', () => {
  const videoElem = document.getElementById('video-player');
  if (videoElem.requestFullscreen) {
    videoElem.requestFullscreen();
  } else if (videoElem.mozRequestFullScreen) {
    videoElem.mozRequestFullScreen();
  } else if (videoElem.webkitRequestFullscreen) {
    videoElem.webkitRequestFullscreen();
  } else if (videoElem.msRequestFullscreen) {
    videoElem.msRequestFullscreen();
  }
});

document.getElementById('uploadBtn').addEventListener('click', () => {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = 'video/*';
  input.onchange = (e) => {
    const file = e.target.files[0];
    const url = URL.createObjectURL(file);
    video.src = url;
    video.load();
    video.play().catch((err) => console.error('Play error:', err));
    if (isHost) {
      broadcast({ type: 'video_src', url });
      sendState();
    }
  };
  input.click();
});

document.getElementById('whatsappInviteBtn').addEventListener('click', () => {
  const phoneNumber = prompt('Enter friend\'s phone number (with country code, e.g., +1234567890):');
  if (phoneNumber) {
    const message = `Join me for a movie night! Click this link to join: ${window.location.href}`;
    const whatsappURL = `https://api.whatsapp.com/send?phone=${phoneNumber}&text=${encodeURIComponent(message)}`;
    window.open(whatsappURL, '_blank');
  }
});

document.getElementById('acceptCallBtn').addEventListener('click', () => {
  alert('Call accepted! Voice chat and video sync started. (Ensure microphone permission is granted)');
});

document.getElementById('callMembersBtn').addEventListener('click', () => {
  const numbers = prompt('Enter multiple phone numbers (comma-separated, e.g., +1234567890,+0987654321):');
  if (numbers) {
    const numberArray = numbers.split(',');
    numberArray.forEach((number) => {
      const message = `Join our movie call! Link: ${window.location.href}`;
      const whatsappURL = `https://api.whatsapp.com/send?phone=${number}&text=${encodeURIComponent(message)}`;
      window.open(whatsappURL, '_blank');
    });
  }
});