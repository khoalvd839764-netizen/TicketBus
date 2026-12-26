import * as FileSystem from "expo-file-system";
import type { TextFiles } from "./staffStore";

const dir = () => FileSystem.documentDirectory ?? "";

export const expoTextFiles: TextFiles = {
  async read(name) {
    const info = await FileSystem.getInfoAsync(dir() + name);
    return info.exists ? FileSystem.readAsStringAsync(dir() + name) : null;
  },
  write: (name, content) => FileSystem.writeAsStringAsync(dir() + name, content),
  remove: (name) => FileSystem.deleteAsync(dir() + name, { idempotent: true }),
  list: () => FileSystem.readDirectoryAsync(dir()),
};
