import { useEffect, useState } from "react";
import "./App.css";
import { Library, Settings, Gamepad2, FileSearchCorner, Moon, Sun } from "lucide-react";
import { open,ask,message } from '@tauri-apps/plugin-dialog';
import GameCardItem from "./GameCard";
import Switch from "react-switch";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Command } from '@tauri-apps/plugin-shell';
import { check } from '@tauri-apps/plugin-updater';
import { relaunch } from '@tauri-apps/plugin-process';
import {isTauri} from "@tauri-apps/api/core";
import GameTranslationStatusCard from "./TranslationStatusGameCard.tsx";
import {getVersion} from "@tauri-apps/api/app";

interface Game {
  name: string;
  executablePath: string;
  isTranslated?: boolean;
}

interface GameTranslationStatus {
  name: string;
  status: string;
}

function App() {
  const [ActiveTab, setActiveTab] = useState("Library");
  const [Loading, setLoading] = useState(false);
  const [Games, setGames] = useState<Game[]>([]);
  const [foundGames, setFoundGames] = useState<boolean>(false)
  const [isFullScreen, setIsFullScreen] = useState<boolean>(() => {
    const savedWindowState = localStorage.getItem('isFullScreen');
    return savedWindowState !== null ? JSON.parse(savedWindowState) : false;
  });
  const [isDarkMode, setIsDarkMode] = useState<boolean>(() => {
    const savedTheme = localStorage.getItem('isDarkMode');
    return savedTheme !== null ? JSON.parse(savedTheme) : true;
  });
  const [isBrowsing, setIsBrowsing] = useState<boolean>(false);
  const [minimizeOnLaunch, setMinimizeOnLaunch] = useState<boolean>(() => {
    const saved = localStorage.getItem('isMinimized');
    return saved !== null ? JSON.parse(saved) : false;
  });
  const [gamesTranslationList, setGamesTranslationList] = useState<GameTranslationStatus[]>()

  const checkForUpdates = async () => {
    try {
      const update = await check();
      if (update) {
        const wantsToUpdate = await ask(`A new update is available -> v${update.version}. Do you want to update?`);
        if (wantsToUpdate) {
          try {
            await fetch("http://localhost:5000/CloseBackend", {method: "POST"});
          }catch (error){
            alert(error);
          }
          await new Promise((r) => setTimeout(r,1000));
          await update.downloadAndInstall();
          await relaunch();
        }
      }
      else {
        await message(`Latest version is installed -> v${await getVersion()}`);
      }
    }
    catch (error) {
      console.error(error);
      alert(`Eroare: ${error}`);
    }
  };
  
  useEffect(() => {
    const startBackend = async () => {
      const command = Command.sidecar('bin/GameTranslatorLogic');
      command.stdout.on('data', line => console.log(`C# Info: ${line}`));
      command.stderr.on('data', line => console.error(`C# Error: ${line}`));

      await command.spawn();
      console.log('Backend started');

      await new Promise(resolve => setTimeout(resolve, 2000));
    }
    void startBackend();
  }, []);

  useEffect(() => {
    if (isTauri()) {
      void checkForUpdates();
    }
  }, []);

  useEffect(() => {
    const fetchGames = async () => {
      localStorage.setItem('hasFetched', "1");
      setLoading(true);
      try {
        const steamResponse = await fetch("http://localhost:5000/SteamGames");
        const epicGamesResponse = await fetch("http://localhost:5000/EpicGames");

        let steamGames: Game[] = [];
        let epicGames: Game[] = [];

        if (steamResponse.ok) {
          steamGames = await steamResponse.json();
        }

        if(epicGamesResponse.ok) {
          epicGames = await epicGamesResponse.json();
        }

        const savedManualGames = JSON.parse(localStorage.getItem('manualGames') || '[]');
        let verifiedManualGames = savedManualGames;

        if(savedManualGames.length > 0){
          const verifyResponse = await fetch(`http://localhost:5000/VerifyManualGames`, {method: "POST", headers: {"Content-Type": "application/json"},body: JSON.stringify(savedManualGames)});
        
          if (verifyResponse.ok){
            verifiedManualGames = await verifyResponse.json();
          }
        }

        const allGames = [...epicGames, ...steamGames, ...verifiedManualGames];
        setGames(allGames);
        setFoundGames(allGames.length > 0);
        localStorage.setItem('manualGames', JSON.stringify(verifiedManualGames));
        
      } catch (error) {
        console.error("Failed to connect", error);
        setGames(JSON.parse(localStorage.getItem('manualGames') || '[]'));
      } finally {
        setLoading(false);
      }
    };
    
    if (localStorage.getItem('hasFetched') === null){
      void fetchGames();
    }
    else {
      const savedGames = localStorage.getItem('manualGames');
      if (savedGames !== null){
        const allGames: Game[] = JSON.parse(savedGames);
        setGames(allGames);
        setFoundGames(true);
      }
    }
  }, []);

  useEffect(() => {
    if (isFullScreen){
      const applyFullScreen = async () => {
        try{
          const appWindow = getCurrentWindow();
          await appWindow.setFullscreen(true);
        }
        catch(error){
          console.error(error);
        }
      };
      void applyFullScreen();
    }
  }, [isFullScreen]);

  useEffect(() => {
    document.documentElement.classList.toggle("light-mode", !isDarkMode);
  }, [isDarkMode]);

  useEffect(() => {
    const SupportedGamesTranslationStatusFill = async (retries = 3) => {
      try{

        if (retries == 3){
          await new Promise(resolve => setTimeout(resolve, 2000));
        }

        const response = await fetch("http://localhost:5000/TranslationListGames");

        if (response.ok){
          const data = await response.json();
          setGamesTranslationList(data);
        }
      }
      catch (error){
        if (retries > 0){
          setTimeout(() => SupportedGamesTranslationStatusFill(retries - 1), 4000);
          console.error(error, "RETRY");
        }
        else{
          console.error("NOT WORKING");
        }
      }
    }

    void SupportedGamesTranslationStatusFill();
  }, []);

  const Browse = async () => {
    setIsBrowsing(true);

    try{
      const selected = await open({
        multiple: false,
        title: 'Add Game',
        filters: [{
          name: 'Executable',
          extensions: ['exe']
        }]
      });

      if(selected !== null){
        await VerifyGame(selected as string);
      }
      else{
        console.log(selected);
      }
    }
    catch(error){
      console.error(error);
    }
    finally{
      setIsBrowsing(false);
    }
  };

  const VerifyGame = async (gamePath: string) => {

    if(gamePath === '' || !gamePath){
      await message("Please select a valid .exe file");
      return;
    }

    try{
      const response = await fetch(`http://localhost:5000/DetectGameByPath?path=${encodeURIComponent(gamePath)}`)

      if(response.ok){
        const data = await response.json();
        const isAlreadyInLibrary = Games.some(game => game.executablePath === data.executablePath);

        if (isAlreadyInLibrary){
          await message(`${data.name} is already in library!`);
          return;
        }
        const userWantsToAdd = await ask(`Found Translation for ${data.name}. Add to library?`);

        if(userWantsToAdd){

          const newGame = { name:data.name, executablePath:data.executablePath, isTranslated:data.isTranslated};
          setGames((prevGames) => [...prevGames, newGame]);

          const savedManualGames = JSON.parse(localStorage.getItem('manualGames') || '[]');
          savedManualGames.push(newGame);
          localStorage.setItem('manualGames', JSON.stringify(savedManualGames));

          await message(`Added ${data.name}`);
        }
      }
      else{
        const errorMessage = await response.json();
        await message(errorMessage);
      }
    }
    catch(error){
      console.error(error);
    }
  }

  const handleFullScreenToggle = async (checked: boolean) => {
    setIsFullScreen(checked);
    localStorage.setItem('isFullScreen', JSON.stringify(checked));

    try{
      const appWindow = getCurrentWindow();
      await appWindow.setFullscreen(checked);
    }
    catch(error){
      console.error("Error at FullScreen toggle:", error);
    }
  };

  const markAsTranslated = async (executablePath: string) => {
    setGames((prevGames) =>
      prevGames.map((game) => 
        game.executablePath === executablePath
        ? {...game, isTranslated: true} : game
      )
    );

    const savedManualGames = JSON.parse(localStorage.getItem('manualGames') || '[]');
    const updatedManualGames = savedManualGames.map((game : Game) =>
      game.executablePath === executablePath
        ? {...game, isTranslated: true}
        : game
    );
    localStorage.setItem('manualGames', JSON.stringify(updatedManualGames)); 
  };

  const handleThemeToggle = async (checked: boolean) => {
    setIsDarkMode(checked);
    localStorage.setItem('isDarkMode', JSON.stringify(checked));
  };

  const handleMinimizeToggle = async (checked: boolean) => {
    setMinimizeOnLaunch(checked);
    localStorage.setItem('minimizeOnLaunch', JSON.stringify(checked));
  }
  
  const handleGameRemove = async (executablePath: string) => {
    setGames(prev => (prev.filter(g => (g.executablePath !== executablePath))));
  };

  return (
    <div className={`Container ${!isDarkMode ? "light-mode" : ""}`}>
      <div className="Menu">
        <ul>
          <li
            onClick={() => {
              setActiveTab("Library");
            }}
            className={ActiveTab === "Library" && !isBrowsing ? "active" : ""}
          >
            <Library size={30} />
          </li>
          <li
            onClick={() => {
             void Browse();
            }}
            className={isBrowsing ? "active" : ""}
          >
            <FileSearchCorner size={30} />
          </li>
          <li
            onClick={() => {
              setActiveTab("SupportedGames");
            }}
            className={ActiveTab === "SupportedGames" && !isBrowsing ? "active" : ""}
          >
            <Gamepad2 size={30} />
          </li>
          <li
            onClick={() => {
              setActiveTab("Settings");
            }}
            className={ActiveTab === "Settings" && !isBrowsing ? "active" : ""}
          >
            <Settings size={30} />
          </li>
        </ul>
      </div>

      <div className={`MainWindow ${!isDarkMode ? "light-mode" : ""}`}>
        {ActiveTab === "Library" && (
          <div className={"Content"}>
            <h2>Library</h2>
            {Loading ? (
              <p>Scanning for games, Please Wait..</p>
            ) : (
                foundGames ? (
                    <div className="GamesGrid">
                      {Games.map((game, index) => (
                          <GameCardItem key={index} game={game} onTranslationComplete={markAsTranslated} onRemove={handleGameRemove} />
                      ))}
                    </div>
                ) : (
                  <p>No games found</p>
                )
            )}
          </div>
        )}
        {ActiveTab === "SupportedGames" && (
          <div className="Content">
            <h2>Supported Games</h2>
            <div className="GamesGrid">
              {
                gamesTranslationList?.map((gameInfo, index) => (
                    <GameTranslationStatusCard key={index} name={gameInfo.name} status={gameInfo.status}></GameTranslationStatusCard>
                ))
              }
            </div>
          </div>
        )}
        {ActiveTab === "Settings" && (
          <div className="Content">
            <h2>Settings</h2>
            <div className="SettingsItems">
              <div className="EachSetting">
                <span>FullScreen Mode</span>
                <Switch
                checked={isFullScreen}
                onChange={handleFullScreenToggle}
                onColor="#28a745"
                offColor="#3f4147"
                uncheckedIcon={false}
                checkedIcon={false}
                height={24}
                width={48}
                />
              </div>
              <div className="EachSetting">
                <span>Theme</span>
                <Switch
                checked={isDarkMode}
                onChange={handleThemeToggle}
                onColor="#000"
                offColor="#eee"
                uncheckedIcon={
                  <div className="Moon">
                    <Moon size={14} color="black" />
                  </div>
                }
                checkedIcon={
                  <div className="Sun">
                    <Sun size={14} color="white" />
                  </div>
                }
                height={24}
                width={48}
                />
              </div>
              <div className="EachSetting">
                <span>Minimize on Game launch</span>
                <Switch
                checked={minimizeOnLaunch}
                onChange={handleMinimizeToggle}
                onColor="#28a745"
                offColor="#3f4147"
                uncheckedIcon={false}
                checkedIcon={false}
                height={24}
                width={48}
                />
              </div>
              <button onClick={checkForUpdates} className={`btn-update ${!isDarkMode ? "light-mode" : ""}`}>Check For Updates</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default App;