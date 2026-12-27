import { lazy, Suspense } from "react";
import { Navigate, Route, Routes } from "react-router";
import Layout from "./components/Layout";
import RequireAuth from "./components/RequireAuth";
import About, { Landing } from "./pages/About";
import Login from "./pages/Login";
import Placeholder from "./pages/Placeholder";
import Settings from "./pages/Settings";
import SubjectDetail from "./pages/SubjectDetail";
import Subjects from "./pages/Subjects";
import Search from "./pages/Search";
import Today from "./pages/Today";
import AiPlanner from "./pages/AiPlanner";

// The calendar library is large; load it only when the Calendar tab is opened.
const Calendar = lazy(() => import("./pages/Calendar"));

export default function App() {
  return (
    <Routes>
      <Route path="login" element={<Login />} />
      <Route path="about" element={<Landing />} />
      <Route element={<RequireAuth />}>
        <Route element={<Layout />}>
          <Route index element={<Navigate to="/today" replace />} />
          <Route path="today" element={<Today />} />
          <Route
            path="calendar"
            element={
              <Suspense fallback={<p className="text-slate-500">Loading calendar…</p>}>
                <Calendar />
              </Suspense>
            }
          />
          <Route path="subjects" element={<Subjects />} />
          <Route path="subjects/:id" element={<SubjectDetail />} />
          <Route path="plan/new" element={<AiPlanner />} />
          <Route path="search" element={<Search />} />
          <Route path="settings" element={<Settings />} />
          <Route path="settings/about" element={<About />} />
          <Route path="*" element={<Placeholder title="Not found" note="That page doesn't exist." />} />
        </Route>
      </Route>
    </Routes>
  );
}
