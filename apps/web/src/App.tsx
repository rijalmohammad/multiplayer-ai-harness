import { Link, Route, Routes, useParams } from "react-router-dom";
import { HomePage } from "./pages/HomePage";
import { RoomPage } from "./pages/RoomPage";

function RoomRoute() {
  const { roomId = "" } = useParams();
  // Remount per room so state never leaks between rooms.
  return <RoomPage key={roomId} roomId={roomId} />;
}

function NotFound() {
  return (
    <div className="center-screen">
      <div className="card">
        <h1>Page not found</h1>
        <p className="muted">That page doesn't exist.</p>
        <Link className="btn btn-primary" to="/">
          Go home
        </Link>
      </div>
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/r/:roomId" element={<RoomRoute />} />
      <Route path="*" element={<NotFound />} />
    </Routes>
  );
}
