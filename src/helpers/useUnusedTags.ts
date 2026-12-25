import { useCallback, useContext, useEffect, useRef } from 'react';
import { SettingsContext } from '../context/SettingsContext';
import { SetupsContext } from '../context/SetupsContext';
import { TagsContext } from '../context/TagsContext';
import { tagsInUse } from './setups';

/**
 * A tag goes away when it was taken off its last track, unless the pattern or a
 * setup asks for it. That happens when the user leaves the screen, whichever way:
 * until then a wrong tap can be tapped back. A tag that was never on a track
 * stays, as it is made before it is put on one. Tell it which tags were taken off.
 */
export const useUnusedTags = (navigation: any): (tagId: string) => void => {
    const { deleteUnused } = useContext(TagsContext);
    const { patternSteps } = useContext(SettingsContext);
    const { setups, status } = useContext(SetupsContext);
    const takenOffRef = useRef(new Set<string>());
    const latestRef = useRef({ deleteUnused, patternSteps, setups, status });
    useEffect(() => {
        latestRef.current = { deleteUnused, patternSteps, setups, status };
    });

    const leave = useCallback(() => {
        const latest = latestRef.current;
        const takenOff = [...takenOffRef.current];
        takenOffRef.current.clear();
        // Setups that were not read may ask for it.
        if (takenOff.length > 0 && latest.status === 'ready') latest.deleteUnused(takenOff, tagsInUse(latest.patternSteps, latest.setups));
    }, []);
    // Another screen opened on top, such as the player.
    useEffect(() => navigation.addListener('blur', leave), [navigation, leave]);
    useEffect(() => leave, [leave]);

    return useCallback((tagId: string) => {
        takenOffRef.current.add(tagId);
    }, []);
};
