package lonelylang.com.server.event;

import lonelylang.com.poker.entity.ClientSide;
import lonelylang.com.poker.entity.Room;
import lonelylang.com.poker.enums.ClientEventCode;
import lonelylang.com.poker.enums.ClientStatus;
import lonelylang.com.poker.enums.RoomStatus;
import lonelylang.com.poker.enums.RoomType;
import lonelylang.com.server.ServerContext;
import lonelylang.com.server.common.ChannelUtils;
import lonelylang.com.server.common.JsonUtils;

/**
 * 监听房间创建事件
 */
public class ServerEventListener_CODE_ROOM_CREATE implements ServerEventListener{
    @Override
        public void call(ClientSide client, String data) {

        Room room=new Room(ServerContext.getServerId());//递增的id
        room.setRoomStatus(RoomStatus.WAIT);//房间创建成功了 等待用户加入
        room.setRoomType(RoomType.PVP);//设置该房间是玩家对战
        room.setRoomOwner(client.getNickname());
        room.getClientSideMap().put(client.getId(),client);
        room.getClientSideList().add(client);
        room.setCurrentSellClient(client.getId());//当前出牌客户端
        room.setCreateTime(System.currentTimeMillis());
        room.setLastFlushTime(System.currentTimeMillis());//当前客户端最后一次刷新时间
        client.setRoomId(room.getId());//把当前房间赋予该客户端
        ServerContext.addRoom(room);//把房间保存到上下文中
        client.setStatus(ClientStatus.NO_READY);//设置客户端没准备
        //通知客户端 房间创建成功
        ChannelUtils.pushToClient(client.getChannel(), ClientEventCode.CODE_ROOM_CREATE_SUCCESS, JsonUtils.toJson(room));

    }
}
