import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { spaceServiceClient } from "@/connect";

export type CatalogView = "EVENTS" | "LATEST" | "ARTISTS" | "VENUES" | "HISTORY" | "FORWARD" | "ALL_ARTISTS" | "ALL_VENUES";

export function useScheduleCatalog(
  viewer: string,
  parent: string,
  view: CatalogView,
  query: string,
  artistKey: string,
  venueKey: string,
  offset: number,
) {
  const [term, setTerm] = useState(query);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(query), 220);
    return () => clearTimeout(timer);
  }, [query]);
  return useQuery({
    queryKey: ["scheduleCatalog", viewer, parent, view, term, artistKey, venueKey, offset],
    enabled: Boolean(viewer && parent),
    gcTime: 0,
    retry: false,
    refetchInterval: view.startsWith("ALL_") || view === "HISTORY" || view === "FORWARD" ? 120000 : 30000,
    queryFn: ({ signal }) => spaceServiceClient.listScheduleCatalog({ parent, view, query: term, artistKey, venueKey, offset }, { signal }),
  });
}
