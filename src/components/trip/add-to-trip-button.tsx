"use client";

import { buttonAdded, buttonPrimary, buttonSecondary } from "@/components/ui";
import { noteTripEdit } from "@/lib/copilot/feedback";
import { addToTrip, removeFromTrip, tripIds, useTrip } from "@/lib/trip-store";

/** quiet：一长串景点里用细边框的样式，只有加进去了才变色（12-02：行程页的景点列表一页几十个金色按钮） */
export function AddToTripButton({ id, text, quiet = false }: { id: string; text: { add: string; added: string }; quiet?: boolean }) {
  const trip = useTrip();
  const added = tripIds(trip).includes(id);

  return (
    <button
      type="button"
      aria-pressed={added}
      onClick={() => {
        if (added) removeFromTrip(id);
        else {
          addToTrip(id);
          noteTripEdit("add");
        }
      }}
      className={added ? buttonAdded : quiet ? buttonSecondary : buttonPrimary}
    >
      {added ? text.added : text.add}
    </button>
  );
}
