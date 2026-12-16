# Manual Testing & 12-Step E2E Verification Checklist

## 12-Step Connected End-to-End Acceptance Workflow
Execute against a live Supabase instance (`STORAGE_MODE=supabase`) and running Backend (`:3001`), Dashboard (`:5173`), and Mobile (`:8081`):

1. [ ] Open Mobile app and sign in as an employee (`employee1@orderking.demo` / configured dev password).
2. [ ] On **Clock**, tap **Clock In** and verify live server-anchored timer starts and persists across app reload.
3. [ ] Tap **Start Break** and verify active break timer starts; confirm **Clock Out** is disabled while break is active.
4. [ ] Tap **End Break** and verify accumulated break minutes update.
5. [ ] Tap **Clock Out** and verify entry closes with status `pending`.
6. [ ] Open Admin Dashboard (`http://localhost:5173`) and verify employee account login is rejected; sign in as admin (`admin@orderking.demo`).
7. [ ] Navigate to **Time Entries** and locate the newly recorded employee entry.
8. [ ] Click **Correct**, verify empty note is rejected, submit correction with a note (or **Approve**), and confirm status updates.
9. [ ] Navigate to **Reports** and select **Weekly**.
10. [ ] Verify the employee's hours, breaks, and overtime reflect the newly recorded entry.
11. [ ] Click **Export CSV** and verify download completes.
12. [ ] Confirm the exported CSV file is stored in Supabase private `exports` bucket and contains accurate, formula-safe rows.
