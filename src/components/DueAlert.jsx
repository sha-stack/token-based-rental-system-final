export default function DueAlert({ dueDay, hasPaid, role, tenantName }) {
  const currentDay = new Date().getDate();
  
  // If they already paid, or it's not yet the due date, show nothing
  if (hasPaid || currentDay < dueDay) return null;

  return (
    <div className="bg-red-100 border-l-4 border-red-500 text-red-700 p-4 mb-6 rounded-r-lg shadow-sm flex items-center gap-3">
      <span className="text-2xl">⚠️</span>
      <div>
        <p className="font-bold">Rent is Overdue!</p>
        <p className="text-sm">
          {role === "tenant" 
            ? `Your rent was due on the ${dueDay}th. Please pay immediately to avoid penalties.` 
            : `${tenantName}'s rent was due on the ${dueDay}th. Please pay on their behalf.`}
        </p>
      </div>
    </div>
  );
}