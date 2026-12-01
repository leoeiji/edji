import { speakerCorners } from '../layout';

it('puts the straight corner on the side of who speaks', () => {
  expect(speakerCorners('edji', 28)).toMatchObject({ borderBottomLeftRadius: 6, borderBottomRightRadius: 28 });
  expect(speakerCorners('you', 28)).toMatchObject({ borderBottomLeftRadius: 28, borderBottomRightRadius: 6 });
});
