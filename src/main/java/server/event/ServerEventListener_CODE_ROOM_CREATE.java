package server.event;

import poker.entity.ClientSide;
import poker.entity.Room;
import poker.enums.ClientEventCode;
import poker.enums.ClientStatus;
import poker.enums.RoomStatus;
import poker.enums.RoomType;
import server.ServerContext;
import server.common.ChannelUtils;
import server.common.JsonUtils;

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
