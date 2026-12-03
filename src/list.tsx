import { Action, ActionPanel, Icon, Keyboard, List, Toast, openExtensionPreferences, showToast } from "@raycast/api";
import { Journey } from "./types";
import { deleteJourney, getJourneys } from "./lib/storage";
import { useEffect, useState } from "react";
import Add from "./add";
import Detail from "./detail";

function formatJourney(journey: Journey) {
  return `${journey.departure.name} -> ${journey.arrival.name}`;
}

export default function ListJourneys() {
  const [journeys, setJourneys] = useState<Journey[]>([]);

  const load = () =>
    getJourneys()
      .then(setJourneys)
      .catch(() => showToast({ title: "Error while displaying journeys", style: Toast.Style.Failure }));

  useEffect(() => {
    load();
  }, []);

  const onDelete = (journey: Journey) =>
    deleteJourney(journey)
      .then(load)
      .catch(() => showToast({ title: "Error while deleting the journey", style: Toast.Style.Failure }));

  return (
    <List>
      {journeys.length > 0 &&
        journeys.map((journey, i) => (
          <List.Item
            key={i}
            title={formatJourney(journey)}
            actions={
              <ActionPanel title={`Actions for ${formatJourney(journey)}`}>
                <Action.Push title="View Hours" target={<Detail journey={journey} />} icon={Icon.List} />
                <Action
                  title="Delete"
                  shortcut={Keyboard.Shortcut.Common.Remove}
                  onAction={() => onDelete(journey)}
                  icon={Icon.Trash}
                />
                <Action title="Open Extension Preferences" onAction={openExtensionPreferences} icon={Icon.Gear} />
              </ActionPanel>
            }
          />
        ))}
      {journeys.length === 0 && (
        <List.EmptyView
          title="No journeys, you can use the 'Add' command to add journey"
          actions={
            <ActionPanel>
              <Action.Push title="Go to Add" target={<Add />} />
              <Action title="Open Extension Preferences" onAction={openExtensionPreferences} />
            </ActionPanel>
          }
        />
      )}
    </List>
  );
}
