import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Trophy, Zap, RefreshCw, Volume2, VolumeX, Shield, Award, User, Compass, Play, Flag, ChevronRight, Activity, Home } from 'lucide-react';
import { GameState, GameMode, Country, Runner, COUNTRIES, WORLD_RECORD, LONG_JUMP_WORLD_RECORD, GAME_MIN_TIME } from './types';
import GameCanvas from './components/GameCanvas';
import sound from './utils/sound';

export default function App() {
  // Game states
  const [gameState, setGameState] = useState<GameState>('START_MENU');
  const [gameMode, setGameMode] = useState<GameMode>('SPRINT');
  const [userName, setUserName] = useState('Sprint Champion');
  const [userCountry, setUserCountry] = useState<Country | null>(null);
  const [opponents, setOpponents] = useState<Country[]>([]);
  const [runners, setRunners] = useState<Runner[]>([]);
  
  // HUD states
  const [raceTime, setRaceTime] = useState(0);
  const [countdown, setCountdown] = useState<string | number>('');
  const [tapStrength, setTapStrength] = useState(0); // rolling average step/s rate
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [lastTappedFoot, setLastTappedFoot] = useState<'left' | 'right' | null>(null);
  const [cameraMode, setCameraMode] = useState<'CHASE' | 'BROADCAST' | 'FINISH' | 'BIRDSEYE'>('CHASE');
  
  // SPRINT Statistics
  const [personalBest, setPersonalBest] = useState<number | null>(null);
  const [goldCount, setGoldCount] = useState(0);
  const [silverCount, setSilverCount] = useState(0);
  const [bronzeCount, setBronzeCount] = useState(0);

  // LONG JUMP Statistics
  const [personalBestLJ, setPersonalBestLJ] = useState<number | null>(null);
  const [ljGoldCount, setLjGoldCount] = useState(0);
  const [ljSilverCount, setLjSilverCount] = useState(0);
  const [ljBronzeCount, setLjBronzeCount] = useState(0);

  // Takeoff / Angle Selection states
  const [isUserTakeoff, setIsUserTakeoff] = useState(false);
  const [lockedAngle, setLockedAngle] = useState<number | null>(null);
  const [angleSweep, setAngleSweep] = useState(0);

  // Intro scan active lane (for warm-up presentation)
  const [introLane, setIntroLane] = useState(1);

  // Load stats from localStorage on mount
  useEffect(() => {
    const savedPB = localStorage.getItem('sprint_pb');
    if (savedPB) setPersonalBest(parseFloat(savedPB));

    const savedGold = localStorage.getItem('sprint_gold');
    if (savedGold) setGoldCount(parseInt(savedGold, 10));

    const savedSilver = localStorage.getItem('sprint_silver');
    if (savedSilver) setSilverCount(parseInt(savedSilver, 10));

    const savedBronze = localStorage.getItem('sprint_bronze');
    if (savedBronze) setBronzeCount(parseInt(savedBronze, 10));

    const savedLJPB = localStorage.getItem('long_jump_pb');
    if (savedLJPB) setPersonalBestLJ(parseFloat(savedLJPB));

    const savedLJGold = localStorage.getItem('long_jump_gold');
    if (savedLJGold) setLjGoldCount(parseInt(savedLJGold, 10));

    const savedLJSilver = localStorage.getItem('long_jump_silver');
    if (savedLJSilver) setLjSilverCount(parseInt(savedLJSilver, 10));

    const savedLJBronze = localStorage.getItem('long_jump_bronze');
    if (savedLJBronze) setLjBronzeCount(parseInt(savedLJBronze, 10));
  }, []);

  // Tapping system refs
  const lastTaps = useRef<number[]>([]);
  const keyState = useRef({ lastKey: '' });
  const countdownTimeouts = useRef<number[]>([]);

  // Clear countdown timeouts
  const clearCountdownTimeouts = () => {
    countdownTimeouts.current.forEach((id) => clearTimeout(id));
    countdownTimeouts.current = [];
  };

  // Trigger foul start
  const triggerFoulStart = () => {
    clearCountdownTimeouts();
    setGameState('FOUL_START');
    if (soundEnabled) {
      sound.playFoulWarning();
      sound.setCrowdIntensity(0.02);
    }
  };

  // Handle Long Jump specific Space/Jump button actions
  const handleLongJumpAction = () => {
    if (gameState !== 'RACING' || gameMode !== 'LONG_JUMP') return;
    
    if (!isUserTakeoff) {
      // Step 1: Initiate slow-motion angle sweeping takeoff
      setIsUserTakeoff(true);
      setLockedAngle(null);
      if (soundEnabled) {
        sound.playTap();
      }
    } else if (lockedAngle === null) {
      // Step 2: Lock the jump angle and initiate the physical leap!
      setLockedAngle(angleSweep);
      if (soundEnabled) {
        sound.playCelebration();
      }
    }
  };

  // Smoothly sweep takeoff angle between 0 and 90 degrees back and forth
  useEffect(() => {
    if (gameMode !== 'LONG_JUMP' || !isUserTakeoff || lockedAngle !== null || gameState !== 'RACING') {
      return;
    }

    let lastTime = performance.now();
    let direction = 1;
    let currentAngle = 0;
    let animId: number;

    const sweepTick = (now: number) => {
      const dt = (now - lastTime) / 1000;
      lastTime = now;

      // Oscillate between 0 and 90 degrees.
      currentAngle += direction * 80 * dt;
      if (currentAngle >= 90) {
        currentAngle = 90;
        direction = -1;
      } else if (currentAngle <= 0) {
        currentAngle = 0;
        direction = 1;
      }

      setAngleSweep(currentAngle);
      animId = requestAnimationFrame(sweepTick);
    };

    animId = requestAnimationFrame(sweepTick);
    return () => cancelAnimationFrame(animId);
  }, [gameMode, isUserTakeoff, lockedAngle, gameState]);

  // Auto-takeoff trigger when reaching 34.0m (1m before takeoff board at 35.0m)
  useEffect(() => {
    const userRunner = runners.find((r) => r.isUser);
    if (gameState === 'RACING' && gameMode === 'LONG_JUMP' && userRunner) {
      if (userRunner.position >= 34.0 && !isUserTakeoff) {
        setIsUserTakeoff(true);
        setLockedAngle(null);
        if (soundEnabled) {
          sound.playTap();
        }
      }
    }
  }, [gameState, gameMode, runners, isUserTakeoff, soundEnabled]);

  // Set up Keyboard listeners for dual-key/spacebar speed pumps during race and foul start during countdown
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      const isStartKey = k === ' ' || k === 'spacebar' || k === 'a' || k === 'arrowleft' || k === 'd' || k === 'arrowright';

      if (!isStartKey) return;

      if (gameState === 'COUNTDOWN' || gameState === 'WARM_UP') {
        if (gameMode !== 'LONG_JUMP') {
          triggerFoulStart();
        }
        return;
      }

      if (gameState !== 'RACING') return;

      // Long Jump Mode Keybindings
      if (gameMode === 'LONG_JUMP') {
        if (k === ' ' || k === 'spacebar') {
          handleLongJumpAction();
          return;
        }
      }

      let isValidTap = false;

      // Alternate runner key tapping mechanism (A and D or Left and Right arrows)
      if (k === ' ' || k === 'spacebar') {
        isValidTap = true;
      } else if (k === 'a' || k === 'arrowleft') {
        if (keyState.current.lastKey !== 'left') {
          keyState.current.lastKey = 'left';
          isValidTap = true;
        }
      } else if (k === 'd' || k === 'arrowright') {
        if (keyState.current.lastKey !== 'right') {
          keyState.current.lastKey = 'right';
          isValidTap = true;
        }
      }

      if (isValidTap) {
        registerTap();
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [gameState, soundEnabled, gameMode, isUserTakeoff, lockedAngle, angleSweep]);

  // Decays current tap strength gradually in real time
  useEffect(() => {
    let decayInterval: number;
    if (gameState === 'RACING') {
      decayInterval = window.setInterval(() => {
        // Clean out taps older than 1 second to recalculate rate
        const now = performance.now();
        lastTaps.current = lastTaps.current.filter((t) => now - t < 1000);
        
        // Calculate steps per second based on active taps
        const rate = lastTaps.current.length; // taps in the last 1.0 second
        
        // Smoothly decay or set tap strength
        setTapStrength((prev) => {
          const target = Math.min(8.0, rate * 0.85); // caps rate at 8.0 units (around 12 taps/sec max speed)
          return prev + (target - prev) * 0.25;
        });
      }, 50);
    } else {
      setTapStrength(0);
      lastTaps.current = [];
    }

    return () => clearInterval(decayInterval);
  }, [gameState]);

  // Audio system controls
  const toggleSound = () => {
    if (soundEnabled) {
      sound.stopCrowdCheer();
      setSoundEnabled(false);
    } else {
      setSoundEnabled(true);
      if (gameState === 'RACING') {
        sound.startCrowdCheer();
        sound.setCrowdIntensity(0.5);
      }
    }
  };

  // Registers a physical step tap click
  const registerTap = () => {
    if (gameState !== 'RACING') return;

    if (soundEnabled) {
      sound.playTap();
    }

    const now = performance.now();
    lastTaps.current.push(now);

    // Dynamic camera action! Switch to side-broadcast cam as you cross 50 meters
    const user = runners.find((r) => r.isUser);
    if (user && user.position > 50 && user.position < 85 && cameraMode === 'CHASE') {
      setCameraMode('BROADCAST');
    } else if (user && user.position >= 85 && cameraMode === 'BROADCAST') {
      setCameraMode('FINISH');
    }
  };

  // Handle mobile split-screen foot taps
  const handleFootTap = (foot: 'left' | 'right') => {
    if (gameState !== 'RACING') return;

    if (gameMode === 'LONG_JUMP' && isUserTakeoff) {
      handleLongJumpAction();
    } else {
      setLastTappedFoot(foot);
      registerTap();
    }
  };

  // Set up 8 athletes (1 user, 7 random distinct CPUs)
  const setupRace = (selectedCountry: Country) => {
    clearCountdownTimeouts();
    setUserCountry(selectedCountry);
    
    // Reset Long Jump specific states
    setIsUserTakeoff(false);
    setLockedAngle(null);
    setAngleSweep(0);
    
    // Choose 7 random other countries
    const available = COUNTRIES.filter((c) => c.code !== selectedCountry.code);
    const shuffled = [...available].sort(() => 0.5 - Math.random());
    const selectedOpponents = shuffled.slice(0, 7);
    setOpponents(selectedOpponents);

    // Map 8 runners to 8 lanes (user gets a central lane, say lane 4)
    const userLane = 4;
    let opponentIdx = 0;

    const athleteList: Runner[] = Array.from({ length: 8 }, (_, i) => {
      const lane = i + 1;
      const isUser = lane === userLane;
      const country = isUser ? selectedCountry : selectedOpponents[opponentIdx++];

      // Dynamic CPU reaction times (0.12s - 0.23s) and slight acceleration variations
      const reaction = isUser ? 0.14 : 0.13 + Math.random() * 0.10;

      const baseName = isUser ? userName : `${country.name} ${gameMode === 'LONG_JUMP' ? 'Jumper' : 'Sprinter'}`;

      return {
        id: `runner-${lane}`,
        name: baseName,
        country,
        isUser,
        lane,
        position: 0,
        speed: 0,
        acceleration: 0,
        runCycle: Math.random() * Math.PI, // randomized leg phases so they don't sync up perfectly
        animationSpeed: 0,
        state: 'idle',
        reactionTime: reaction,
      };
    });

    setRunners(athleteList);
    setRaceTime(0);
    setGameState('WARM_UP');
    setIntroLane(1);
    
    // Start quiet ambient stadium crowd cheering!
    if (soundEnabled) {
      sound.startCrowdCheer();
      sound.setCrowdIntensity(0.1);
    }
  };

  // Run through professional TV lane-by-lane scan intro presentation
  useEffect(() => {
    let introTimer: number;
    if (gameState === 'WARM_UP') {
      if (gameMode === 'LONG_JUMP') {
        // Skip straight to user's lane (lane 4)
        setIntroLane(4);
      } else {
        introTimer = window.setInterval(() => {
          setIntroLane((prev) => {
            if (prev >= 8) {
              clearInterval(introTimer);
              return 8;
            }
            return prev + 1;
          });
        }, 2500); // 2.5 seconds per runner showcase
      }
    }
    return () => clearInterval(introTimer);
  }, [gameState, gameMode]);

  // Initiate countdown sequence
  const startCountdown = () => {
    clearCountdownTimeouts();

    // Reset Long Jump specific states
    setIsUserTakeoff(false);
    setLockedAngle(null);
    setAngleSweep(0);

    if (gameMode === 'LONG_JUMP') {
      // Direct jump start for Long Jump mode (no 3-2-1 countdown, no foul start)
      setGameState('RACING');
      setCameraMode('CHASE'); // Reset camera to action chase cam
      if (soundEnabled) {
        sound.startCrowdCheer();
        sound.setCrowdIntensity(0.5);
      }
      return;
    }

    setGameState('COUNTDOWN');
    setCountdown('3');
    
    if (soundEnabled) {
      sound.playCountdownBeep(false);
      sound.setCrowdIntensity(0.12); // Crowd gets quiet, holding breath
    }

    const t1 = window.setTimeout(() => {
      setCountdown('2');
      if (soundEnabled) {
        sound.playCountdownBeep(false);
      }
      const t2 = window.setTimeout(() => {
        setCountdown('1');
        if (soundEnabled) {
          sound.playCountdownBeep(false);
        }
        const t3 = window.setTimeout(() => {
          // On '1' the gunshot fires and the race state triggers!
          setCountdown('GO!');
          setGameState('RACING');
          setCameraMode('CHASE'); // Reset camera to action chase cam
          if (soundEnabled) {
            sound.playGunshot();
            sound.setCrowdIntensity(0.5);
          }
        }, 1000);
        countdownTimeouts.current.push(t3);
      }, 1000);
      countdownTimeouts.current.push(t2);
    }, 1000);
    countdownTimeouts.current.push(t1);
  };

  // Handle final race results
  const handleRaceFinished = (finalRunners: Runner[]) => {
    const isLJ = gameMode === 'LONG_JUMP';

    if (isLJ) {
      // --- LONG JUMP RESULTS ---
      // Process final results and make sure foul status is accurate
      const processedResults = finalRunners.map((runner) => {
        return {
          ...runner,
          jumpDistance: runner.isFoul ? 0 : runner.jumpDistance || 0,
        };
      });

      // Sort by jump distance descending (larger distance is better). If foul, they go last
      processedResults.sort((a, b) => {
        if (a.isFoul && b.isFoul) return 0;
        if (a.isFoul) return 1;
        if (b.isFoul) return -1;
        return (b.jumpDistance || 0) - (a.jumpDistance || 0);
      });

      // Assign ranks
      processedResults.forEach((runner, idx) => {
        runner.rank = idx + 1;
      });

      setRunners(processedResults);
      setGameState('FINISHED');

      // Update medals and personal best
      const userResult = processedResults.find((r) => r.isUser);
      if (userResult && userResult.rank && !userResult.isFoul) {
        const userRank = userResult.rank;
        const userDist = userResult.jumpDistance || 0;

        if (userRank === 1) {
          const nextCount = ljGoldCount + 1;
          setLjGoldCount(nextCount);
          localStorage.setItem('long_jump_gold', nextCount.toString());
        } else if (userRank === 2) {
          const nextCount = ljSilverCount + 1;
          setLjSilverCount(nextCount);
          localStorage.setItem('long_jump_silver', nextCount.toString());
        } else if (userRank === 3) {
          const nextCount = ljBronzeCount + 1;
          setLjBronzeCount(nextCount);
          localStorage.setItem('long_jump_bronze', nextCount.toString());
        }

        // Check for new Personal Best
        if (!personalBestLJ || userDist > personalBestLJ) {
          setPersonalBestLJ(userDist);
          localStorage.setItem('long_jump_pb', userDist.toFixed(2));
        }
      }

      if (soundEnabled) {
        sound.setCrowdIntensity(0.85);
      }
    } else {
      // --- SPRINT RESULTS (Original) ---
      const processedResults = finalRunners.map((runner) => {
        let finalTime = runner.finishTime || 12.0;
        if (finalTime < GAME_MIN_TIME) {
          finalTime = GAME_MIN_TIME;
        }
        return {
          ...runner,
          finishTime: finalTime,
        };
      });

      processedResults.sort((a, b) => (a.finishTime || 0) - (b.finishTime || 0));
      processedResults.forEach((runner, idx) => {
        runner.rank = idx + 1;
      });

      setRunners(processedResults);
      setGameState('FINISHED');

      const userResult = processedResults.find((r) => r.isUser);
      if (userResult && userResult.rank) {
        const userRank = userResult.rank;
        const userTime = userResult.finishTime || 99;

        if (userRank === 1) {
          const nextCount = goldCount + 1;
          setGoldCount(nextCount);
          localStorage.setItem('sprint_gold', nextCount.toString());
        } else if (userRank === 2) {
          const nextCount = silverCount + 1;
          setSilverCount(nextCount);
          localStorage.setItem('sprint_silver', nextCount.toString());
        } else if (userRank === 3) {
          const nextCount = bronzeCount + 1;
          setBronzeCount(nextCount);
          localStorage.setItem('sprint_bronze', nextCount.toString());
        }

        if (!personalBest || userTime < personalBest) {
          setPersonalBest(userTime);
          localStorage.setItem('sprint_pb', userTime.toFixed(2));
        }
      }

      if (soundEnabled) {
        sound.setCrowdIntensity(0.8);
      }
    }
  };

  // Reset and return back to country select or menu
  const resetToMenu = () => {
    clearCountdownTimeouts();
    sound.stopCrowdCheer();
    setGameState('SELECT_COUNTRY');
    setRunners([]);
    setRaceTime(0);
    setCountdown('');
  };

  // Return to the absolute main menu (START_MENU)
  const returnToHome = () => {
    clearCountdownTimeouts();
    sound.stopCrowdCheer();
    setGameState('START_MENU');
    setRunners([]);
    setRaceTime(0);
    setCountdown('');
    setIsUserTakeoff(false);
    setLockedAngle(null);
    setAngleSweep(0);
    setTapStrength(0);
    lastTaps.current = [];
  };

  const restartRace = () => {
    if (userCountry) {
      setupRace(userCountry);
    }
  };

  // Safe checks for user index
  const activeUserRunner = runners.find((r) => r.isUser);
  const activeUserRank = activeUserRunner?.rank || 1;

  return (
    <div id="olympic-sprint-app" className="relative w-screen h-screen overflow-hidden bg-slate-950 font-sans text-slate-100 flex flex-col md:flex-row">
      
      {/* 1. WORLD RECORD & SOUND CONTROLS (Floating top bar) */}
      <div id="stadium-top-floating-bar" className="absolute top-2 sm:top-4 left-2 sm:left-4 right-2 sm:right-4 z-20 flex justify-between items-start pointer-events-none">
        
        {/* Left Side: Olympic HUD Header & Medal Status */}
        <div className="flex flex-col gap-1 sm:gap-2 pointer-events-auto">
          <div className="bg-black/65 border border-white/10 backdrop-blur-md border-l-4 border-l-yellow-400 p-1.5 sm:p-3 md:p-4 rounded-r-lg sm:rounded-r-xl shadow-2xl flex flex-col">
            <div className="text-[7px] sm:text-[9px] md:text-[10px] uppercase tracking-widest text-slate-400 font-extrabold mb-0.5">Final Round</div>
            <div className="text-[10px] sm:text-sm md:text-xl font-display font-black italic tracking-tighter text-white">
              {gameMode === 'LONG_JUMP' ? "MEN'S LONG JUMP" : "MEN'S 100M SPRINT"}
            </div>
          </div>

          <div className="bg-black/60 border border-white/10 backdrop-blur-md px-1.5 sm:px-3 py-0.5 sm:py-1.5 rounded-lg sm:rounded-xl flex items-center gap-1 sm:gap-2.5 shadow-lg self-start">
            <Award className="text-yellow-400 w-3 h-3 sm:w-4 sm:h-4 animate-pulse" />
            <span className="font-display font-bold text-[8px] sm:text-[10px] tracking-wider text-slate-300 hidden sm:inline uppercase">MEDALS:</span>
            <div className="flex gap-1 font-mono text-[8px] sm:text-[10px] font-bold">
              <span className="bg-yellow-400/10 text-yellow-400 border border-yellow-400/20 px-1 sm:px-1.5 py-0.5 rounded flex items-center gap-0.5">
                🥇 {gameMode === 'LONG_JUMP' ? ljGoldCount : goldCount}
              </span>
              <span className="bg-slate-300/10 text-slate-300 border border-slate-300/30 px-1 sm:px-1.5 py-0.5 rounded flex items-center gap-0.5">
                🥈 {gameMode === 'LONG_JUMP' ? ljSilverCount : silverCount}
              </span>
              <span className="bg-amber-700/10 text-amber-500 border border-amber-700/30 px-1 sm:px-1.5 py-0.5 rounded flex items-center gap-0.5">
                🥉 {gameMode === 'LONG_JUMP' ? ljBronzeCount : bronzeCount}
              </span>
            </div>
          </div>

          {/* Live speeds / position tracker of competitors */}
          {gameState === 'RACING' && runners.length > 0 && (!activeUserRunner || activeUserRunner.position <= 0.1) && (
            <div className="bg-black/75 border border-white/10 backdrop-blur-md p-1.5 sm:p-2.5 rounded-lg sm:rounded-xl shadow-2xl flex flex-col gap-1 sm:gap-1.5 max-w-[130px] sm:max-w-[200px] transition duration-300 animate-fade-in pointer-events-auto">
              <div className="text-[6px] sm:text-[9px] uppercase tracking-wider font-extrabold text-blue-400 flex items-center gap-0.5 sm:gap-1 border-b border-white/5 pb-1 mb-0.5">
                <Zap className="w-1.5 sm:w-3 h-1.5 sm:h-3 text-yellow-400 animate-pulse" /> LIVE TRACKER
              </div>
              <div className="flex flex-col gap-0.5 sm:gap-1">
                {[...runners]
                  .sort((a, b) => b.position - a.position)
                  .map((runner, index) => {
                    const isUser = runner.isUser;
                    return (
                      <div
                        key={runner.id}
                        className={`flex items-center justify-between px-1 sm:px-1.5 py-0.5 rounded text-[6px] sm:text-[10px] font-mono transition-all ${
                          isUser
                            ? 'bg-yellow-400/25 text-yellow-300 border border-yellow-400/40 font-bold'
                            : 'text-slate-300 bg-white/5 border border-transparent'
                        }`}
                      >
                        <div className="flex items-center gap-0.5 sm:gap-1 truncate">
                          <span className="font-bold text-[5px] sm:text-[8px] text-slate-500 w-1 sm:w-2 text-center">
                            {index + 1}
                          </span>
                          <span className="text-[7px] sm:text-xs select-none">{runner.country.emoji}</span>
                          <span className="truncate max-w-[30px] sm:max-w-[55px] text-[5px] sm:text-[9px] font-sans">
                            {isUser ? 'YOU' : runner.country.code}
                          </span>
                        </div>
                        <div className="flex items-center gap-0.5 text-right font-mono">
                          <span className="text-[6px] sm:text-[10px] font-bold text-yellow-300">
                            {runner.speed.toFixed(1)}
                          </span>
                          <span className="text-[4px] sm:text-[7px] text-slate-500 hidden sm:inline">m/s</span>
                        </div>
                      </div>
                    );
                  })}
              </div>
            </div>
          )}
        </div>

        {/* Right Side: World Record Billboard & Controls & Current Race Time */}
        <div className="flex flex-col items-end gap-1 sm:gap-2 pointer-events-auto">
          <div className="flex gap-1.5 sm:gap-2 items-center">
            <div className="bg-black/80 backdrop-blur-md px-2 sm:px-3.5 py-0.5 sm:py-1.5 rounded-full border border-white/20 flex items-center gap-1 sm:gap-2 shadow-lg">
              <Trophy className="text-yellow-400 w-3 sm:w-3.5 h-3 sm:h-3.5" />
              <span className="text-[7px] sm:text-[9px] text-yellow-400 font-bold uppercase tracking-tighter hidden xs:inline">World Record</span>
              <span className="font-mono text-[9px] sm:text-xs md:text-sm font-black italic text-white">
                {gameMode === 'LONG_JUMP' ? `${LONG_JUMP_WORLD_RECORD.toFixed(2)}m` : `${WORLD_RECORD.toFixed(2)}s`}
              </span>
            </div>

            {/* Restart Button */}
            {gameState !== 'START_MENU' && userCountry && (
              <button
                id="restart-race-btn"
                onClick={restartRace}
                className="p-1 sm:p-2 rounded-lg sm:rounded-xl bg-blue-600/95 border border-blue-500/30 text-white hover:bg-blue-500 transition shadow-lg flex items-center justify-center cursor-pointer gap-1 font-display font-extrabold text-[8px] sm:text-[10px] tracking-wider uppercase px-2 sm:px-2.5"
                title="Restart Event"
              >
                <RefreshCw className="w-3 sm:w-3.5 h-3 sm:h-3.5" />
                <span className="hidden xs:inline">Restart</span>
              </button>
            )}

            {/* Home Menu Button */}
            {gameState !== 'START_MENU' && (
              <button
                id="home-menu-btn"
                onClick={returnToHome}
                className="p-1 sm:p-2 rounded-lg sm:rounded-xl bg-red-600/95 border border-red-500/30 text-white hover:bg-red-500 transition shadow-lg flex items-center justify-center cursor-pointer gap-1 font-display font-extrabold text-[8px] sm:text-[10px] tracking-wider uppercase px-2 sm:px-2.5"
                title="Return to Main Menu"
              >
                <Home className="w-3 sm:w-3.5 h-3 sm:h-3.5" />
                <span className="hidden xs:inline">Home</span>
              </button>
            )}

            {/* Sound Toggle */}
            <button
              id="sound-toggle-btn"
              onClick={toggleSound}
              className="p-1 sm:p-2 rounded-lg sm:rounded-xl bg-black/80 border border-white/20 text-slate-300 hover:text-white hover:bg-slate-800/80 transition shadow-lg flex items-center justify-center cursor-pointer"
              title={soundEnabled ? 'Mute Sounds' : 'Unmute Sounds'}
            >
              {soundEnabled ? <Volume2 className="w-3 sm:w-4 h-3 sm:h-4 text-emerald-400" /> : <VolumeX className="w-3 sm:w-4 h-3 sm:h-4 text-slate-500" />}
            </button>
          </div>

          {/* Current Live Race Timer or Long Jump speed / angle sweeps */}
          {(gameState === 'RACING' || gameState === 'FINISHED') && (
            <div className="bg-black/80 backdrop-blur-md px-2.5 sm:px-4 py-1 sm:py-2 rounded-lg sm:rounded-xl border border-white/20 text-right shadow-2xl animate-fade-in">
              {gameMode === 'LONG_JUMP' ? (
                <>
                  {activeUserRunner?.state === 'foul' || activeUserRunner?.isFoul ? (
                    <>
                      <div className="text-[7px] sm:text-[9px] uppercase font-bold text-red-500 tracking-wider">Takeoff Status</div>
                      <div className="text-sm sm:text-2xl md:text-4xl font-mono font-black text-red-500 leading-none mt-0.5">
                        FOUL
                      </div>
                    </>
                  ) : activeUserRunner?.jumpDistance !== undefined ? (
                    <>
                      <div className="text-[7px] sm:text-[9px] uppercase font-bold text-emerald-400 tracking-wider">Jump Distance</div>
                      <div className="text-sm sm:text-2xl md:text-4xl font-mono font-black text-emerald-400 leading-none mt-0.5">
                        {activeUserRunner.jumpDistance.toFixed(2)}m
                      </div>
                    </>
                  ) : isUserTakeoff && lockedAngle === null ? (
                    <>
                      <div className="text-[7px] sm:text-[9px] uppercase font-bold text-yellow-400 tracking-wider">Takeoff Angle</div>
                      <div className="text-sm sm:text-2xl md:text-4xl font-mono font-black text-yellow-400 leading-none mt-0.5">
                        {angleSweep.toFixed(0)}°
                      </div>
                    </>
                  ) : isUserTakeoff && lockedAngle !== null ? (
                    <>
                      <div className="text-[7px] sm:text-[9px] uppercase font-bold text-yellow-400 tracking-wider">Locked Angle</div>
                      <div className="text-sm sm:text-2xl md:text-4xl font-mono font-black text-yellow-400 leading-none mt-0.5">
                        {lockedAngle.toFixed(0)}°
                      </div>
                    </>
                  ) : (
                    <>
                      <div className="text-[7px] sm:text-[9px] uppercase font-bold text-slate-400 tracking-wider">Runway Speed</div>
                      <div className="text-sm sm:text-2xl md:text-4xl font-mono font-black text-blue-400 leading-none mt-0.5">
                        {(activeUserRunner?.speed || 0).toFixed(1)} <span className="text-[9px] sm:text-xs">m/s</span>
                      </div>
                    </>
                  )}
                </>
              ) : (
                <div className="flex flex-col items-end">
                  <div className="text-[7px] sm:text-[9px] uppercase font-bold text-slate-400 tracking-wider">Current Time</div>
                  <div className="text-sm sm:text-2xl md:text-4xl font-mono font-black text-yellow-400 tabular-nums leading-none mt-0.5">
                    {raceTime > 0 ? raceTime.toFixed(2) : "00.00"}s
                  </div>
                  {gameState === 'RACING' && (
                    <div className="text-[6px] sm:text-[9px] font-mono font-semibold text-slate-300 mt-1 flex items-center gap-1 bg-black/40 px-1.5 py-0.5 rounded border border-white/5">
                      <Zap className="w-2 sm:w-3 h-2 sm:h-3 text-yellow-400 animate-pulse" /> Speed: <span className="text-blue-400 font-black">{(activeUserRunner?.speed || 0).toFixed(1)} m/s</span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* 2. MAIN 3D GAME CANVASES */}
      <div id="main-stadium-3d-frame" className="flex-1 h-full w-full relative z-10">
        <GameCanvas
          gameState={gameState}
          gameMode={gameMode}
          userCountry={userCountry}
          opponents={opponents}
          cameraMode={cameraMode}
          setCameraMode={setCameraMode}
          tapStrength={tapStrength}
          raceTime={raceTime}
          setRaceTime={setRaceTime}
          runnersState={runners}
          setRunnersState={setRunners}
          onRaceFinished={handleRaceFinished}
          countdownValue={countdown}
          isUserTakeoff={isUserTakeoff}
          lockedAngle={lockedAngle}
        />

        {/* Long Jump Controls & Active Angel Gauge HUD */}
        {gameState === 'RACING' && gameMode === 'LONG_JUMP' && (
          <div className="absolute inset-0 pointer-events-none z-20">
            {/* On-screen controls for Long Jump */}
            <div className="absolute bottom-6 left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-auto">
              {!isUserTakeoff ? (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleLongJumpAction();
                  }}
                  className="px-8 py-4 bg-red-600 hover:bg-red-500 active:scale-95 text-white text-lg font-display font-black tracking-widest uppercase rounded-2xl shadow-[0_0_30px_rgba(220,38,38,0.4)] transition cursor-pointer flex items-center gap-2 border border-red-400/30"
                >
                  <Compass className="w-5 h-5 animate-spin" /> JUMP TAKE-OFF
                </button>
              ) : lockedAngle === null ? (
                <button
                  onClick={(e) => {
                    e.stopPropagation();
                    handleLongJumpAction();
                  }}
                  className="px-8 py-4 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-lg font-display font-black tracking-widest uppercase rounded-2xl shadow-[0_0_30px_rgba(16,185,129,0.4)] transition cursor-pointer flex items-center gap-2 border border-emerald-400/30 animate-pulse"
                >
                  🎯 LOCK ANGLE ({angleSweep.toFixed(0)}°)
                </button>
              ) : null}
            </div>

            {/* Semicircular Angle Sweeper Gauge Overlay */}
            {isUserTakeoff && lockedAngle === null && (
              <div className="absolute inset-x-0 top-1/3 flex flex-col items-center justify-center pointer-events-none">
                <div className="bg-black/85 border border-white/20 p-2.5 sm:p-5 rounded-2xl md:rounded-3xl shadow-2xl flex flex-col items-center backdrop-blur-md max-w-[180px] md:max-w-xs text-center border-b-yellow-400 border-b-2 scale-75 sm:scale-90 md:scale-100 origin-center">
                  <span className="text-[8px] md:text-[10px] font-mono tracking-widest uppercase text-yellow-400 font-bold">Angle Selection</span>
                  <h3 className="text-xs sm:text-xl font-display font-black text-white italic uppercase mt-0.5 md:mt-1">Aim for 45°!</h3>
                  
                  {/* Graphical Gauge */}
                  <div className="relative w-36 h-18 sm:w-48 sm:h-24 overflow-hidden mt-2 sm:mt-4 border-b border-white/10">
                    {/* Semicircle track */}
                    <div className="absolute inset-0 rounded-t-full border-4 border-dashed border-white/20" />
                    <div className="absolute inset-4 rounded-t-full border-2 border-dashed border-white/10" />
                    
                    {/* Ideal 45-degree sweet spot zone marker */}
                    <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-8 h-8 sm:w-12 sm:h-12 bg-emerald-500/10 rounded-t-full border-t-2 border-emerald-400 border-dashed" title="Sweet Spot" />

                    {/* Sweeping Line/Needle */}
                    <div 
                      className="absolute bottom-0 left-1/2 w-0.5 sm:w-1 h-14 sm:h-20 bg-yellow-400 origin-bottom transition-all duration-75"
                      style={{ 
                        transform: `translateX(-50%) rotate(${angleSweep - 90}deg)` 
                      }}
                    />
                    
                    {/* Center pivot point */}
                    <div className="absolute bottom-0 left-1/2 -translate-x-1/2 w-3 h-3 sm:w-4 sm:h-4 bg-white rounded-full border-2 border-slate-900" />
                  </div>
                  
                  <div className="text-lg sm:text-3xl font-mono font-black text-yellow-400 mt-2 sm:mt-3 tabular-nums">
                    {angleSweep.toFixed(1)}°
                  </div>
                  
                  <div className="text-[7px] sm:text-[9px] font-mono uppercase text-slate-400 tracking-wider mt-1 hidden md:block">
                    Press Space or click LOCK to jump!
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* Tapping Zone / Area Trigger */}
        {gameState === 'RACING' && (
          <div
            id="tap-accelerate-detector"
            onPointerDown={() => {
              if (gameMode === 'LONG_JUMP' && isUserTakeoff) {
                // If in angle select phase, clicking anywhere on screen locks the angle!
                handleLongJumpAction();
              } else {
                registerTap();
              }
            }}
            className="absolute inset-0 z-10 cursor-pointer select-none active:bg-blue-500/5 transition duration-75 flex flex-col items-center justify-center pointer-events-auto"
          >
            {/* Visual Tap Indicator overlays */}
            {(!activeUserRunner || activeUserRunner.position <= 0.1) && (
              <div className="absolute top-24 md:top-1/4 left-1/2 -translate-x-1/2 flex flex-col items-center pointer-events-none text-center px-4 animate-bounce">
                <Activity className="w-5 h-5 md:w-8 md:h-8 text-blue-400 mb-1 sm:mb-2 animate-pulse" />
                <h2 className="text-xs sm:text-lg md:text-xl font-display font-extrabold uppercase tracking-widest text-white drop-shadow-lg">
                  {gameMode === 'LONG_JUMP'
                    ? (isUserTakeoff 
                        ? "Tap to Lock Angle!" 
                        : "Sprint to the board!"
                      )
                    : "Tap or Click repeatedly!"
                  }
                </h2>
                <p className="text-[10px] md:text-xs text-slate-300 font-mono mt-1 max-w-sm drop-shadow-md hidden sm:block">
                  {gameMode === 'LONG_JUMP' 
                    ? (isUserTakeoff 
                        ? "Aim for 45° for the perfect flight path! Hit SPACE or click to Leap!" 
                        : "Tap A and D to sprint down the runway, then hit SPACE to Choose Angle!"
                      )
                    : "Or press Space or alternate A and D keys!"
                  }
                </p>
              </div>
            )}

            {/* Alternating foot buttons for mobile tapping */}
            <div className="absolute bottom-20 md:bottom-28 left-4 right-4 flex justify-between gap-3 max-w-xs sm:max-w-sm mx-auto pointer-events-auto md:hidden z-30">
              <button
                onPointerDown={(e) => {
                  e.stopPropagation();
                  handleFootTap('left');
                }}
                className={`flex-1 py-3.5 rounded-xl border font-display font-black text-xs uppercase tracking-wider text-center shadow-xl transition duration-100 active:scale-95 cursor-pointer flex items-center justify-center gap-1 ${
                  lastTappedFoot === 'left'
                    ? 'bg-yellow-400 border-yellow-300 text-black shadow-[0_0_15px_rgba(250,204,21,0.4)] scale-105'
                    : 'bg-black/75 border-white/10 text-yellow-400 hover:border-yellow-400/30'
                }`}
              >
                🦶 LEFT STEP
              </button>
              <button
                onPointerDown={(e) => {
                  e.stopPropagation();
                  handleFootTap('right');
                }}
                className={`flex-1 py-3.5 rounded-xl border font-display font-black text-xs uppercase tracking-wider text-center shadow-xl transition duration-100 active:scale-95 cursor-pointer flex items-center justify-center gap-1 ${
                  lastTappedFoot === 'right'
                    ? 'bg-yellow-400 border-yellow-300 text-black shadow-[0_0_15px_rgba(250,204,21,0.4)] scale-105'
                    : 'bg-black/75 border-white/10 text-yellow-400 hover:border-yellow-400/30'
                }`}
              >
                🦶 RIGHT STEP
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 3. TRANSITION OVERLAYS / INTERFACE MENUS */}
      <AnimatePresence mode="wait">
        
        {/* START MENU */}
        {gameState === 'START_MENU' && (
          <motion.div
            id="start-menu-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-30 bg-gradient-to-br from-slate-950 via-slate-900 to-black flex flex-col justify-start sm:justify-center items-center px-4 sm:px-6 overflow-y-auto py-8 sm:py-12"
          >
            <div className="w-full max-w-lg text-center flex flex-col items-center my-auto">
              
              {/* Olympic Ring Accents */}
              <div className="flex gap-1.5 mb-6 opacity-60">
                <div className="w-4 h-4 rounded-full border-2 border-yellow-400/80" />
                <div className="w-4 h-4 rounded-full border-2 border-slate-400/80" />
                <div className="w-4 h-4 rounded-full border-2 border-white/80" />
                <div className="w-4 h-4 rounded-full border-2 border-yellow-400/40" />
                <div className="w-4 h-4 rounded-full border-2 border-slate-400/40" />
              </div>

              <h1 className="text-4xl xs:text-5xl md:text-7xl font-display font-black italic tracking-tighter text-white uppercase drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)]">
                {gameMode === 'LONG_JUMP' ? "Long Jump" : "100m Sprint"}
              </h1>
              <p className="text-yellow-400 font-display font-black tracking-widest text-xs md:text-sm uppercase mt-1">
                🏆 OLYMPIC TRACK & FIELD CHAMPIONSHIP
              </p>

              {/* Game Mode Selector */}
              <div className="mt-8 bg-black/60 border border-white/10 backdrop-blur-md p-1.5 rounded-2xl flex w-full max-w-sm shadow-xl">
                <button
                  onClick={() => setGameMode('SPRINT')}
                  className={`flex-1 py-3 text-xs font-display font-black tracking-widest uppercase rounded-xl transition cursor-pointer flex items-center justify-center gap-2 ${
                    gameMode === 'SPRINT'
                      ? 'bg-yellow-400 text-black shadow-lg shadow-yellow-400/10'
                      : 'text-slate-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Activity className="w-4 h-4" /> 100m Sprint
                </button>
                <button
                  onClick={() => setGameMode('LONG_JUMP')}
                  className={`flex-1 py-3 text-xs font-display font-black tracking-widest uppercase rounded-xl transition cursor-pointer flex items-center justify-center gap-2 ${
                    gameMode === 'LONG_JUMP'
                      ? 'bg-yellow-400 text-black shadow-lg shadow-yellow-400/10'
                      : 'text-slate-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Compass className="w-4 h-4" /> Long Jump
                </button>
              </div>

              {/* Personal Best card */}
              {gameMode === 'LONG_JUMP' ? (
                personalBestLJ ? (
                  <div className="mt-5 bg-black/60 border border-white/10 backdrop-blur-md rounded-2xl p-4 flex items-center justify-between gap-6 w-full shadow-2xl max-w-sm">
                    <div className="flex items-center gap-3">
                      <Zap className="text-yellow-400 w-5 h-5 animate-pulse" />
                      <span className="text-slate-400 text-xs font-mono tracking-wider uppercase font-medium">Your Best Jump</span>
                    </div>
                    <span className="text-2xl font-display font-extrabold text-yellow-400 tracking-tight">{personalBestLJ.toFixed(2)}m</span>
                  </div>
                ) : null
              ) : (
                personalBest ? (
                  <div className="mt-5 bg-black/60 border border-white/10 backdrop-blur-md rounded-2xl p-4 flex items-center justify-between gap-6 w-full shadow-2xl max-w-sm">
                    <div className="flex items-center gap-3">
                      <Zap className="text-yellow-400 w-5 h-5 animate-pulse" />
                      <span className="text-slate-400 text-xs font-mono tracking-wider uppercase font-medium">Your Personal Best</span>
                    </div>
                    <span className="text-2xl font-display font-extrabold text-yellow-400 tracking-tight">{personalBest.toFixed(2)}s</span>
                  </div>
                ) : null
              )}

              {/* Welcome box */}
              <div className="mt-6 bg-black/60 border border-white/10 backdrop-blur-md p-6 rounded-3xl w-full flex flex-col gap-4 shadow-2xl">
                <div className="flex flex-col items-start gap-1">
                  <label className="text-slate-400 text-xs font-mono uppercase tracking-wider">Athlete Name</label>
                  <div className="relative w-full">
                    <User className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500 w-4 h-4" />
                    <input
                      type="text"
                      value={userName}
                      onChange={(e) => setUserName(e.target.value.substring(0, 18))}
                      maxLength={18}
                      className="w-full bg-black/80 border border-white/10 focus:border-yellow-400 focus:ring-1 focus:ring-yellow-400/50 text-white rounded-xl py-3 pl-11 pr-4 text-sm font-medium transition outline-none"
                      placeholder="Enter athlete name..."
                    />
                  </div>
                </div>

                <button
                  id="enter-olympics-btn"
                  onClick={() => setGameState('SELECT_COUNTRY')}
                  className="w-full py-4 px-6 bg-yellow-400 hover:bg-yellow-300 text-black rounded-xl font-display font-black tracking-widest text-sm transition shadow-[0_0_40px_rgba(250,204,21,0.25)] active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2 uppercase"
                >
                  Enter Olympics <ChevronRight className="w-4 h-4 stroke-[3]" />
                </button>
              </div>

              <div className="mt-6 text-slate-500 text-[10px] font-mono tracking-wider max-w-xs uppercase leading-relaxed">
                {gameMode === 'LONG_JUMP' 
                  ? "Sprint at high speed, trigger jump at takeoff board, then time the angle at 45° for a world-class jump distance!" 
                  : "Aim for Usain Bolt's legendary 9.58s. Playable via Touch, Clicks, or Keyboard spacebar/alternate arrow keys."
                }
              </div>
            </div>
          </motion.div>
        )}

        {/* SELECT COUNTRY */}
        {gameState === 'SELECT_COUNTRY' && (
          <motion.div
            id="select-country-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-0 z-30 bg-gradient-to-b from-slate-950 to-black flex flex-col justify-start sm:justify-center items-center px-4 overflow-y-auto py-6 sm:py-10"
          >
            <div className="w-full max-w-3xl flex flex-col items-center my-auto">
              <span className="text-yellow-400 font-display font-black tracking-widest text-xs uppercase mb-1">STAGE 1/2</span>
              <h2 className="text-3xl md:text-5xl font-display font-black italic text-white uppercase tracking-tighter mb-2 text-center">
                Select Your Country
              </h2>
              <p className="text-slate-400 text-xs md:text-sm font-sans mb-8 text-center max-w-md">
                Every country wears a unique athletic kit. Choose yours to compete on the Olympic stage.
              </p>

              {/* Country Grid */}
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 w-full mb-8">
                {COUNTRIES.map((c) => (
                  <button
                    key={c.code}
                    onClick={() => setupRace(c)}
                    className="flex flex-col items-center justify-center p-4 bg-black/60 hover:bg-black/45 border border-white/10 hover:border-yellow-400/60 hover:shadow-[0_0_15px_rgba(250,204,21,0.15)] rounded-2xl transition cursor-pointer group shadow-xl"
                  >
                    <span className="text-3xl mb-2 group-hover:scale-110 transition duration-150 select-none">
                      {c.emoji}
                    </span>
                    <span className="text-sm font-display font-bold text-white tracking-tight">
                      {c.name}
                    </span>
                    <span className="text-[10px] font-mono text-slate-500 tracking-widest font-bold uppercase mt-1">
                      {c.code}
                    </span>

                    {/* Miniature T-Shirt Color Indicator */}
                    <div className="flex gap-1 mt-3">
                      <div
                        className="w-3 h-3 rounded-full border border-slate-700/60"
                        style={{ backgroundColor: c.primaryColor }}
                        title="Shirt Color"
                      />
                      <div
                        className="w-3 h-3 rounded-full border border-slate-700/60"
                        style={{ backgroundColor: c.secondaryColor }}
                        title="Shorts Color"
                      />
                    </div>
                  </button>
                ))}
              </div>

              <button
                onClick={() => setGameState('START_MENU')}
                className="px-6 py-2.5 bg-black/80 border border-white/10 hover:bg-slate-800 text-slate-400 hover:text-white rounded-xl text-xs font-mono tracking-wider uppercase transition cursor-pointer hover:border-yellow-400/40"
              >
                ← Back to Menu
              </button>
            </div>
          </motion.div>
        )}

        {/* WARM UP INTRODUCTIONS */}
        {gameState === 'WARM_UP' && runners.length > 0 && (
          <motion.div
            id="warmup-intro-overlay"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="absolute inset-x-0 bottom-10 z-30 px-4 pointer-events-none select-none flex flex-col items-center"
          >
            {/* Athlete line up info card (simulates TV broadcast graphics) */}
            <div className="w-full max-w-md bg-black/85 border-l-4 border-l-yellow-400 border border-white/10 rounded-r-2xl p-4 shadow-2xl flex items-center gap-4 backdrop-blur-md pointer-events-auto">
              
              {/* Lane circular indicator */}
              <div className="w-12 h-12 rounded-xl bg-yellow-400/10 border border-yellow-400/40 text-yellow-400 flex flex-col items-center justify-center">
                <span className="text-[8px] font-mono tracking-widest uppercase">LANE</span>
                <span className="text-xl font-display font-extrabold leading-none">{introLane}</span>
              </div>

              {/* Runner Details */}
              {(() => {
                const runner = runners.find((r) => r.lane === introLane);
                if (!runner) return null;
                return (
                  <div className="flex-1 flex flex-col">
                    <span className="text-[9px] font-mono tracking-widest text-yellow-400 uppercase font-bold">
                      INTRODUCING ATHLETES
                    </span>
                    <h3 className="text-lg font-display font-black italic text-white tracking-tight leading-tight mt-0.5">
                      {runner.name}
                    </h3>
                    <div className="flex items-center gap-1.5 mt-0.5">
                      <span className="text-sm">{runner.country.emoji}</span>
                      <span className="text-xs font-mono text-slate-400 uppercase tracking-wider">
                        {runner.country.name} ({runner.country.code})
                      </span>
                    </div>
                  </div>
                );
              })()}

              {/* Interactive Start block */}
              {(introLane === 8 || gameMode === 'LONG_JUMP') && (
                <button
                  id="intro-ready-start-btn"
                  onClick={startCountdown}
                  className="px-5 py-3 bg-yellow-400 hover:bg-yellow-300 text-black font-display font-black tracking-widest text-xs uppercase rounded-xl transition shadow-lg shadow-yellow-400/20 pointer-events-auto cursor-pointer animate-pulse"
                >
                  READY START
                </button>
              )}

              {introLane < 8 && gameMode !== 'LONG_JUMP' && (
                <button
                  onClick={startCountdown}
                  className="px-3.5 py-2.5 bg-white/10 hover:bg-white/20 text-white font-display font-bold tracking-wider text-[10px] uppercase rounded-xl transition pointer-events-auto cursor-pointer border border-white/10"
                >
                  SKIP INTRO
                </button>
              )}
            </div>
            
            <p className="text-[10px] font-mono text-slate-500 tracking-widest uppercase mt-3">
              ATHLETE WARM-UP & INTRODUCTIONS IN PROGRESS
            </p>
          </motion.div>
        )}

        {/* COUNTDOWN OVERLAY */}
        {gameState === 'COUNTDOWN' && (
          <motion.div
            id="countdown-timer-overlay"
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 1.2 }}
            transition={{ duration: 0.15 }}
            onPointerDown={triggerFoulStart}
            className="absolute inset-0 z-30 flex flex-col justify-center items-center bg-black/60 cursor-pointer select-none pointer-events-auto"
          >
            {/* Pulse effect overlay */}
            <div className="absolute inset-0 bg-yellow-450/10 camera-flash-overlay opacity-20" />

            <div className="relative">
              <span className="absolute -inset-10 bg-slate-900/40 blur-3xl rounded-full" />
              <motion.span
                key={countdown}
                initial={{ scale: 0.3, opacity: 0 }}
                animate={{ scale: 1, opacity: 1 }}
                transition={{ type: 'spring', damping: 10, stiffness: 100 }}
                className={`relative z-10 text-9xl md:text-[14rem] font-display font-black italic tracking-tighter drop-shadow-[0_8px_24px_rgba(0,0,0,0.6)] ${
                  countdown === 'GO!' ? 'text-yellow-400' : 'text-white'
                }`}
              >
                {countdown}
              </motion.span>
            </div>

            <span className="text-xs md:text-sm font-mono tracking-[0.25em] text-yellow-400 font-bold uppercase mt-6 drop-shadow-md bg-black/85 px-5 py-2 rounded-full border border-white/10 shadow-xl">
              {countdown === 'GO!' ? 'GUNSHOT FIRED!' : 'ON YOUR MARKS...'}
            </span>
          </motion.div>
        )}

        {/* FINISHED RESULTS SCREEN */}
        {gameState === 'FINISHED' && runners.length > 0 && (
          <motion.div
            id="race-finished-results-overlay"
            initial={{ opacity: 0, y: 30 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 30 }}
            className="absolute inset-0 z-30 bg-gradient-to-b from-slate-950 to-black flex flex-col justify-center items-center px-4 overflow-y-auto py-10"
          >
            <div className="w-full max-w-2xl bg-black/85 border border-white/10 p-6 md:p-8 rounded-3xl shadow-2xl flex flex-col items-center">
              
              {/* Gold laurels if user won */}
              {activeUserRank === 1 ? (
                <div className="flex flex-col items-center mb-2 animate-bounce">
                  <div className="w-16 h-16 rounded-full bg-yellow-400/10 border-2 border-yellow-400 flex items-center justify-center text-3xl shadow-[0_0_20px_rgba(250,204,21,0.2)]">
                    🥇
                  </div>
                  <h2 className="text-2xl md:text-3xl font-display font-black text-yellow-400 tracking-tighter uppercase mt-2 italic">
                    Olympic Champion!
                  </h2>
                </div>
              ) : (
                <div className="flex flex-col items-center mb-2">
                  <div className="w-16 h-16 rounded-full bg-white/10 border-2 border-white/20 flex items-center justify-center text-3xl">
                    🏃
                  </div>
                  <h2 className="text-2xl md:text-3xl font-display font-black text-slate-100 tracking-tighter uppercase mt-2 italic">
                    Race Completed!
                  </h2>
                </div>
              )}

              <p className="text-xs font-mono text-slate-400 tracking-wider uppercase mb-6">
                {gameMode === 'LONG_JUMP' ? "Men's Long Jump Final Results" : "Men's 100m Sprint Final Results"}
              </p>

              {/* RESULTS LIST - Optimized for Smartphones with Scrollable Bento box */}
              <div className="w-full max-h-[220px] xs:max-h-[260px] sm:max-h-[380px] overflow-y-auto pr-1 mb-6 flex flex-col gap-2 scrollbar-thin scrollbar-thumb-slate-800 scrollbar-track-transparent">
                {runners.map((runner) => {
                  const isUser = runner.isUser;
                  const rank = runner.rank || 1;
                  const medal = rank === 1 ? '🥇' : rank === 2 ? '🥈' : rank === 3 ? '🥉' : null;
                  
                  // Check WR breakdown dynamically
                  const isWR = gameMode === 'LONG_JUMP'
                    ? !runner.isFoul && (runner.jumpDistance || 0) >= LONG_JUMP_WORLD_RECORD
                    : (runner.finishTime || 99) <= WORLD_RECORD;

                  return (
                    <div
                      key={runner.id}
                      className={`flex items-center justify-between p-3 rounded-2xl border transition duration-150 ${
                        isUser
                          ? 'bg-yellow-400/15 border-yellow-400/30 text-yellow-400 shadow-[inset_0_1px_3px_rgba(250,204,21,0.15)]'
                          : 'bg-black/60 border-white/5'
                      }`}
                    >
                      {/* Left Block: Rank, Flag, Name */}
                      <div className="flex items-center gap-3">
                        <span className="w-6 text-center font-display font-extrabold text-sm text-slate-400">
                          {medal ? (
                            <span className="text-lg select-none">{medal}</span>
                          ) : (
                            `${rank}`
                          )}
                        </span>
                        <span className="text-xl select-none">{runner.country.emoji}</span>
                        <div className="flex flex-col">
                          <span className="text-sm font-display font-bold text-white flex items-center gap-2">
                            {runner.name}
                            {isUser && (
                              <span className="text-[9px] font-mono font-extrabold bg-yellow-400/20 text-yellow-400 px-1.5 py-0.5 rounded border border-yellow-400/30 uppercase tracking-widest">
                                YOU
                              </span>
                            )}
                          </span>
                          <span className="text-[10px] font-mono text-slate-500 tracking-wider uppercase">
                            Lane {runner.lane} • {runner.country.name}
                          </span>
                        </div>
                      </div>

                      {/* Right Block: Badges & Timing / Distance */}
                      <div className="flex items-center gap-3 font-mono">
                        {isWR && (
                          <span className="text-[9px] font-extrabold bg-yellow-400/15 text-yellow-400 border border-yellow-400/30 px-2 py-0.5 rounded-md uppercase tracking-wider animate-pulse flex items-center gap-1">
                            👑 WR
                          </span>
                        )}
                        <div className="flex flex-col items-end">
                          {gameMode === 'LONG_JUMP' ? (
                            <>
                              <span className={`text-base font-extrabold tracking-tight ${runner.isFoul ? 'text-red-500' : isUser ? 'text-yellow-400' : 'text-slate-200'}`}>
                                {runner.isFoul ? 'FOUL' : `${(runner.jumpDistance || 0).toFixed(2)}m`}
                              </span>
                              <span className="text-[9px] text-slate-500">
                                {isUser && lockedAngle !== null ? `Angle: ${lockedAngle.toFixed(1)}°` : runner.isFoul ? 'Foul jump' : 'Valid jump'}
                              </span>
                            </>
                          ) : (
                            <>
                              <span className={`text-base font-extrabold tracking-tight ${isUser ? 'text-yellow-400' : 'text-slate-200'}`}>
                                {(runner.finishTime || 0).toFixed(2)}s
                              </span>
                              <span className="text-[9px] text-slate-500">
                                Rx: +{runner.reactionTime.toFixed(3)}s
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* ACTION BUTTONS */}
              <div className="flex flex-col sm:flex-row gap-3 w-full">
                <button
                  id="retry-race-btn"
                  onClick={restartRace}
                  className="flex-1 py-3.5 px-6 bg-yellow-400 hover:bg-yellow-300 text-black rounded-xl font-display font-black text-xs uppercase tracking-widest transition shadow-[0_0_30px_rgba(250,204,21,0.2)] active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2"
                >
                  <RefreshCw className="w-4 h-4 stroke-[3]" /> Run Again
                </button>
                <button
                  id="change-country-btn"
                  onClick={resetToMenu}
                  className="flex-1 py-3.5 px-6 bg-black border border-white/15 hover:border-yellow-400/40 text-slate-200 hover:text-white rounded-xl font-display font-bold text-xs uppercase tracking-widest transition active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2"
                >
                  <Flag className="w-4 h-4 text-slate-400" /> Change Country
                </button>
              </div>
            </div>
          </motion.div>
        )}

        {/* FOUL START SCREEN */}
        {gameState === 'FOUL_START' && (
          <motion.div
            id="foul-start-overlay"
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.95 }}
            className="absolute inset-0 z-30 bg-black/90 backdrop-blur-md flex flex-col justify-center items-center px-4"
          >
            <div className="w-full max-w-md bg-slate-900 border-2 border-red-500/30 p-6 md:p-8 rounded-3xl shadow-2xl flex flex-col items-center text-center">
              <div className="w-16 h-16 rounded-full bg-red-500/10 border-2 border-red-500 flex items-center justify-center text-3xl mb-4 animate-pulse">
                🚨
              </div>
              
              <h2 className="text-3xl md:text-4xl font-display font-black text-red-500 tracking-tighter uppercase italic">
                Foul Start!
              </h2>
              
              <p className="text-slate-300 font-medium text-sm mt-3 max-w-xs leading-relaxed">
                You pressed a running key or tapped the screen before the gunshot fired!
              </p>
              
              <div className="mt-2 bg-red-500/10 text-red-400 border border-red-500/20 px-3 py-1 rounded-md text-xs font-mono font-bold uppercase tracking-widest">
                Rule 162.7: False Start
              </div>

              <div className="w-full mt-8 flex flex-col gap-3">
                <button
                  id="restart-foul-btn"
                  onClick={restartRace}
                  className="w-full py-3.5 px-6 bg-yellow-400 hover:bg-yellow-300 text-black rounded-xl font-display font-black text-xs uppercase tracking-widest transition shadow-[0_0_20px_rgba(250,204,21,0.25)] active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2"
                >
                  <RefreshCw className="w-4 h-4 stroke-[3]" /> Try Again
                </button>
                <button
                  id="change-country-foul-btn"
                  onClick={resetToMenu}
                  className="w-full py-3.5 px-6 bg-black border border-white/15 hover:border-yellow-400/40 text-slate-200 hover:text-white rounded-xl font-display font-bold text-xs uppercase tracking-widest transition active:scale-[0.98] cursor-pointer flex items-center justify-center gap-2"
                >
                  <Flag className="w-4 h-4 text-slate-400" /> Change Country
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
