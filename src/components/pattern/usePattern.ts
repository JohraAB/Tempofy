import { useContext, useMemo } from 'react';
import { NowPlayingContext } from '../../context/NowPlayingContext';
import { SettingsContext } from '../../context/SettingsContext';
import { TagsContext } from '../../context/TagsContext';
import { PatternPlace } from '../../engine/engine';
import { PatternStep } from '../../engine/patterns';
import { placeText, stepAfter, stepTagNames } from '../../helpers/patternTexts';
import { matchesStep } from '../../helpers/trackSelection';

/** The names of the tags for the texts of a step or a setup: see `stepTagNames`. */
export const useStepTagNames = (): ((tagId: string) => string) => {
    const { nameOf, isDeleted } = useContext(TagsContext);
    return useMemo(() => stepTagNames(nameOf, isDeleted), [nameOf, isDeleted]);
};

export interface PatternNow {
    /** Of the track on screen, and of the one after it. */
    place?: PatternPlace;
    nextPlace?: PatternPlace;
    /** "Step 1 of 3 · track 2 of 2". Null when the track is not from the pattern. */
    where: string | null;
    /** The step that is played after this one. Null when there is no other. */
    then: PatternStep | null;
    /** Every step is one track. */
    oneEach: boolean;
    names: (tagId: string) => string;
}

/** Where the pattern is, for the views of what plays. Null when one tempo is chosen. */
export const usePatternNow = (): PatternNow | null => {
    const { tempo, selection } = useContext(NowPlayingContext);
    const { patternSteps, bpmRange } = useContext(SettingsContext);
    const { trackTags } = useContext(TagsContext);
    const names = useStepTagNames();
    const { mode, place, nextPlace, stepCount } = tempo;
    const index = place?.index;
    const { tracks } = selection;
    const after = useMemo(() => (
        mode !== 'pattern' || index === undefined
            ? null
            : stepAfter(patternSteps, index, step => tracks.some(track => matchesStep(track, step, bpmRange, trackTags)))
    ), [mode, index, patternSteps, tracks, bpmRange, trackTags]);
    if (mode !== 'pattern') return null;
    const oneEach = patternSteps.every(({ count }) => count === 1);
    // After the last track of a step the engine knows it, and shows it as the next track: it also
    // passes over a step whose only track was just played.
    const isLast = place !== undefined && place.turn >= place.turns;
    return {
        place,
        nextPlace,
        where: place ? placeText(place, stepCount, oneEach) : null,
        then: place && !(isLast && after) ? after : nextPlace?.step ?? after,
        oneEach,
        names,
    };
};
